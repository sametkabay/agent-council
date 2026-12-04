import { CouncilError, runCouncil } from "@/core/engine";
import { redactEvent } from "@/core/redact";
import { toCouncilConfig, type CouncilProfileConfig } from "@/core/config";
import { shortenWithGates, type ShortenOutcome } from "@/core/summary";
import type { CouncilEvent, LiveEvent, ModelClient } from "@/core/types";
import { createHttpModel, createZibbyModel } from "@/providers-http";
import { redactRecord, type SessionRecord } from "@/storage/db";
import type { KeyVault } from "@/vault/keyVault";

export interface RunInput {
  config: CouncilProfileConfig;
  question: string;
  vault: KeyVault;
  /**
   * Goes on with a session that failed, was stopped or was cut off, instead of starting a new one. Its
   * events, seed and creation time are kept; the same `sid` comes back with the log grown, and the
   * returned record replaces the stored one. `config` and `question` should be the record's own.
   */
  resume?: Pick<SessionRecord, "events" | "createdAt" | "lazy">;
  /**
   * Tests pass a fake fetch to exercise the HTTP client path. Production omits this and uses the
   * Zibby App Kit client (no visitor keys).
   */
  fetch?: typeof fetch;
  seed?: number;
  onEvent?: (event: CouncilEvent) => void;
  /**
   * A seat's event the moment it happens, ahead of the log (which gets the seats of a phase
   * together, in seat order). Redacted like `onEvent`; it has no `seq`.
   */
  onProgress?: (event: LiveEvent) => void;
  /**
   * Stops the session: every model call in flight is cut short and no new one starts. What the
   * council had written by then comes back as a failed record whose `session.failed` names the
   * cancelled call; the hall tells it from a real failure with `wasStopped`.
   */
  signal?: AbortSignal;
  /** Base of the retry backoff in ms (1, 2, 4 s by default). Tests pass 0 so a failing fake does not wait. */
  retryDelayMs?: number;
  /** Tells the model clients the tab came back after being hidden; see `HttpModelOptions.onResume`. */
  onResume?: (listener: (away: { hiddenAt: number }) => void) => () => void;
  /** See `HttpModelOptions.onDeadStream`. */
  onDeadStream?: () => void;
  /** Zibby contract §5: ask before retrying a `session_cap_reached` call with `capAck`. */
  confirmSessionCap?: (details: { spentCr: number | null; capCr: number | null }) => Promise<boolean>;
}

function randomSeed(): number {
  return globalThis.crypto.getRandomValues(new Uint32Array(1))[0]! >>> 1;
}

function modelFor(
  config: CouncilProfileConfig,
  vault: KeyVault,
  fetchImpl?: typeof fetch,
  onResume?: RunInput["onResume"],
  onDeadStream?: RunInput["onDeadStream"],
  confirmSessionCap?: RunInput["confirmSessionCap"],
): ModelClient {
  const timeoutMs = (config.limits?.callTimeoutSec ?? 240) * 1000;
  const concurrency = config.limits?.concurrency.http ?? 4;
  // Unit tests inject `fetch` and keep the HTTP path. Production always uses Zibby.
  if (fetchImpl !== undefined) {
    return createHttpModel({
      profiles: config.profiles,
      seats: config.defaults.seats,
      getKey: (keyRef) => vault.get(keyRef),
      getHeaders: (keyRef, names) => vault.getHeaders(keyRef, names),
      secrets: () => vault.secrets(),
      timeoutMs,
      concurrency,
      fetch: fetchImpl,
      ...(onResume === undefined ? {} : { onResume }),
      ...(onDeadStream === undefined ? {} : { onDeadStream }),
    });
  }
  return createZibbyModel({
    profiles: config.profiles,
    seats: config.defaults.seats,
    timeoutMs,
    concurrency,
    secrets: () => vault.secrets(),
    ...(onResume === undefined ? {} : { onResume }),
    ...(onDeadStream === undefined ? {} : { onDeadStream }),
    ...(confirmSessionCap === undefined ? {} : { confirmSessionCap }),
  });
}

/**
 * Runs one council through Zibby (production) or a test HTTP fake. Nothing raw leaves here
 * (analysis §8.4): every live event goes through `redactEvent` before `onEvent` and `onProgress`,
 * and the returned record, failed or not, is `redactRecord`ed with the vault's keys.
 */
export async function runSession(input: RunInput): Promise<SessionRecord> {
  const record = await runRaw(input);
  return redactRecord(record, input.vault.secrets());
}

/** Extra attempts after a transient model-call failure (so up to 4 tries in all). */
export const MODEL_CALL_RETRIES = 3;

async function runRaw(input: RunInput): Promise<SessionRecord> {
  const { config, question, vault } = input;
  const model = modelFor(config, vault, input.fetch, input.onResume, input.onDeadStream, input.confirmSessionCap);
  const resume = input.resume;
  const created = resume?.events.find((event) => event.type === "session.created");
  const seed = resume ? Number(created?.data.seed) : (input.seed ?? randomSeed());
  const councilConfig = toCouncilConfig(config, question, seed);
  const createdAt = resume?.createdAt ?? Date.now();
  const lazy = resume?.lazy ?? {};
  const onEvent = input.onEvent;
  const onProgress = input.onProgress;
  try {
    const result = await runCouncil(councilConfig, model, {
      maxRetries: MODEL_CALL_RETRIES,
      retryDelayMs: input.retryDelayMs ?? 1000,
      ...(resume === undefined ? {} : { resumeFrom: resume.events }),
      ...(input.signal === undefined ? {} : { signal: input.signal }),
      ...(onEvent === undefined ? {} : { onEvent: (event: CouncilEvent) => onEvent(redactEvent(event, vault.secrets())) }),
      ...(onProgress === undefined
        ? {}
        : { onProgress: (event: LiveEvent) => onProgress(redactEvent(event, vault.secrets())) }),
    });
    return {
      sid: result.sid,
      createdAt,
      question,
      status: "completed",
      winnerSeat: result.winnerSeat,
      config,
      events: result.events,
      lazy,
    };
  } catch (error) {
    if (!(error instanceof CouncilError) || error.events.length === 0) throw error;
    return {
      sid: error.events[0]!.sid,
      createdAt,
      question,
      status: "failed",
      winnerSeat: null,
      config,
      events: error.events,
      lazy,
    };
  }
}

/**
 * Shortens one non-winning answer. The user asked for it (lazy), so the cost is theirs to see.
 * Same call, same fidelity gates, same single repair as the winner's summary. It never throws.
 */
export async function summarizeAnswer(input: {
  config: CouncilProfileConfig;
  question: string;
  text: string;
  vault: KeyVault;
  fetch?: typeof fetch;
}): Promise<ShortenOutcome & { profileId: string | null }> {
  const profileId = input.config.referee.profileId;
  if (profileId === null) return { ok: false, reason: "call_failed", message: "no referee", calls: 0, profileId };
  const outcome = await shortenWithGates({
    model: modelFor(input.config, input.vault, input.fetch),
    profileId,
    question: input.question,
    sourceText: input.text,
    round: input.config.defaults.rounds,
  });
  return { ...outcome, profileId };
}
