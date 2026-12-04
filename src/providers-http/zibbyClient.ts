import { publishBalance, streamZibbyAi, ZibbyAiError, type ZibbyRequest, type ZibbyResult } from "@zibby-run/app-kit";
import type { CouncilProfile } from "@/core/config";
import { createStreamRedactor, redactText } from "@/core/redact";
import type { ModelCallHooks, ModelClient, ModelRequest, ModelResponse } from "@/core/types";
import { buildPrompt, parseReply } from "./format.ts";
import { DEFAULT_DEAD_AFTER_MS, ProviderError } from "./client.ts";
import { resolveZibbyTextModel } from "./zibbyModels.ts";

const MAX_TOKENS = 4096;

export interface ZibbyModelOptions {
  profiles: readonly CouncilProfile[];
  seats: readonly string[];
  /** Per call. Default 240 s. */
  timeoutMs?: number;
  /** In-flight calls at once. Default 4. */
  concurrency?: number;
  /** Tests inject a fake stream; production uses `streamZibbyAi`. */
  stream?: typeof streamZibbyAi;
  /** Known secrets for stream/error redaction (visitor keys are empty on this line). */
  secrets?: () => readonly string[];
  /** See `HttpModelOptions.onResume`. */
  onResume?: (listener: (away: { hiddenAt: number }) => void) => () => void;
  /** Silence on an open stream after which a return from a hidden tab ends it. Default 30 s. */
  deadAfterMs?: number;
  /** See `HttpModelOptions.onDeadStream`. */
  onDeadStream?: () => void;
  /**
   * Contract §5: on `session_cap_reached`, ask; if the person continues, retry the same call
   * with `capAck: true`. Returning false (or omitting this) ends the call as a non-retryable error.
   */
  confirmSessionCap?: (details: { spentCr: number | null; capCr: number | null }) => Promise<boolean>;
}

class Gate {
  private active = 0;
  private readonly waiting: Array<() => void> = [];
  constructor(private readonly limit: number) {}

  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.active >= this.limit) {
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    } else {
      this.active += 1;
    }
    try {
      return await task();
    } finally {
      const next = this.waiting.shift();
      if (next) next();
      else this.active -= 1;
    }
  }
}

function actionLabel(phase: ModelRequest["phase"]): string {
  switch (phase) {
    case "answer":
      return "council_answer";
    case "critique":
      return "council_critique";
    case "revise":
      return "council_revise";
    case "referee":
      return "council_referee";
  }
}

function buildPayload(request: ModelRequest, catalogId: string, zibbyProvider: "anthropic" | "openai"): Record<string, unknown> {
  const prompt = buildPrompt(request);
  if (zibbyProvider === "anthropic") {
    return {
      model: catalogId,
      max_tokens: MAX_TOKENS,
      system: prompt.system,
      messages: [{ role: "user", content: prompt.user }],
    };
  }
  return {
    model: catalogId,
    max_tokens: MAX_TOKENS,
    messages: [
      { role: "system", content: prompt.system },
      { role: "user", content: prompt.user },
    ],
  };
}

function formatZibbyError(error: ZibbyAiError): string {
  const status = error.status;
  const prefix = status === null ? "" : `HTTP ${status}: `;
  switch (error.code) {
    case "insufficient_credits":
      return `${prefix}Not enough Zibby credits for this call. Open Credits (/credits) to top up.`;
    case "session_cap_reached": {
      const spent = typeof error.details?.spent_cr === "number" ? error.details.spent_cr : null;
      const cap = typeof error.details?.cap_cr === "number" ? error.details.cap_cr : null;
      const detail =
        spent !== null && cap !== null ? ` Spent ${spent} of ${cap} credits this session.` : "";
      return `${prefix}This session hit the Zibby spending cap.${detail}`;
    }
    case "unauthenticated":
      return `${prefix}Sign in on Zibby to use AI.`;
    case "locked":
      return `${prefix}Your Zibby account is on hold.`;
    case "rate_limited":
      return `${prefix}Too many AI calls just now. Try again in a moment.`;
    case "unknown_model":
      return `${prefix}That model is not available on Zibby.`;
    case "network":
      return error.message || "Network or CORS error";
    case "malformed_stream":
      return error.message || "The stream ended before the reply was complete";
    default:
      return `${prefix}${error.message || "The AI call failed."}`;
  }
}

function isRetryableZibby(code: ZibbyAiError["code"]): boolean {
  return code === "rate_limited" || code === "network" || code === "malformed_stream";
}

function numberDetail(details: Record<string, unknown> | undefined, key: string): number | null {
  const value = details?.[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function assertComplete(result: ZibbyResult & { chargeKnown?: boolean }): void {
  // Kit may resolve truncated / provider-error SSE streams with a terminal frame still missing a
  // stop reason or any text. Match main: never treat that as a shorter answer — retryable.
  if (
    !result.terminal ||
    result.chargeKnown === false ||
    result.stopReason === null ||
    !(result.text || "").trim()
  ) {
    throw new ProviderError("The stream ended before the reply was complete", null);
  }
}

/**
 * Model client that talks to Zibby's `/api/ai` proxy. No visitor API key, no vault
 * material — credits are billed on the host. `src/core` stays unaware of Zibby.
 *
 * Kit 0.6.1 does not expose token `usage` or a separate `reasoning` channel on
 * `ZibbyResult` / `onDelta`; those fields stay absent rather than invented.
 */
export function createZibbyModel(options: ZibbyModelOptions): ModelClient {
  const timeoutMs = options.timeoutMs ?? 240_000;
  const gate = new Gate(Math.max(1, options.concurrency ?? 4));
  const byId = new Map(options.profiles.map((profile) => [profile.id, profile]));
  const stream = options.stream ?? streamZibbyAi;
  const deadAfterMs = options.deadAfterMs ?? DEFAULT_DEAD_AFTER_MS;

  const profileFor = (request: ModelRequest): CouncilProfile => {
    const id = request.seat === "hakem" ? request.hakemProfileId : options.seats[request.seat];
    const profile = id === undefined ? undefined : byId.get(id);
    if (!profile) throw new ProviderError("No model profile for this call", null, { retryable: false });
    return profile;
  };

  // Seats call in parallel and hit the cap together: they share one question and its answer.
  let capQuestion: Promise<boolean> | null = null;
  const askSessionCap = (details: { spentCr: number | null; capCr: number | null }): Promise<boolean> => {
    capQuestion ??= (options.confirmSessionCap?.(details) ?? Promise.resolve(false)).finally(() => {
      capQuestion = null;
    });
    return capQuestion;
  };

  const send = async (request: ModelRequest, hooks: ModelCallHooks | undefined): Promise<ModelResponse> => {
    const profile = profileFor(request);
    const catalog = resolveZibbyTextModel(profile.model);
    const secrets = options.secrets?.() ?? [];
    const limit = profile.timeoutSec === undefined ? timeoutMs : profile.timeoutSec * 1000;
    const timeout = AbortSignal.timeout(limit);
    const revive = new AbortController();
    const signal = AbortSignal.any([...(hooks?.signal ? [hooks.signal] : []), timeout, revive.signal]);
    const zibbyReq: ZibbyRequest = {
      action: actionLabel(request.phase),
      provider: catalog.zibbyProvider,
      model: catalog.id,
      payload: buildPayload(request, catalog.id, catalog.zibbyProvider),
    };

    let lastActivity = Date.now();
    let streamOpen = false;
    let revived = false;
    const unwatch = options.onResume?.((away) => {
      if (!streamOpen || revived || lastActivity > away.hiddenAt || Date.now() - lastActivity < deadAfterMs) return;
      revived = true;
      options.onDeadStream?.();
      revive.abort();
    });

    const runOnce = async (capAck: boolean) => {
      const textGuard = createStreamRedactor(secrets);
      const onDelta = hooks?.onDelta
        ? (chunk: string) => {
            lastActivity = Date.now();
            if (chunk === "") return;
            const safe = textGuard.push(chunk);
            if (safe !== "") hooks.onDelta!({ text: safe });
          }
        : undefined;
      streamOpen = true;
      lastActivity = Date.now();
      try {
        return await stream(zibbyReq, {
          signal,
          ...(capAck ? { capAck: true } : {}),
          ...(onDelta ? { onDelta } : {}),
        });
      } finally {
        const rest = textGuard.flush();
        if (rest !== "" && hooks?.onDelta) hooks.onDelta({ text: rest });
        streamOpen = false;
      }
    };

    const finish = (result: ZibbyResult & { chargeKnown?: boolean }): ModelResponse => {
      if (result.terminal) publishBalance(result.terminal.balance_cr);
      assertComplete(result);
      // usage / reasoning: not on ZibbyResult in kit 0.6.1 — leave unset.
      return parseReply(request, redactText((result.text || "").trim(), secrets));
    };

    try {
      return finish(await runOnce(false));
    } catch (error) {
      if (revived && !hooks?.signal?.aborted) {
        throw new ProviderError("Connection lost while the tab was hidden", null);
      }
      if (error instanceof ProviderError) throw error;
      if (hooks?.signal?.aborted) throw new ProviderError("Cancelled", null, { retryable: false });

      const timedOut = timeout.aborted && !hooks?.signal?.aborted && !revived;
      if (timedOut || (error instanceof Error && error.name === "TimeoutError")) {
        throw new ProviderError(`Timed out after ${Math.round(limit / 1000)}s`, null);
      }
      if (error instanceof Error && error.name === "AbortError") {
        throw new ProviderError("Cancelled", null, { retryable: false });
      }

      if (error instanceof ZibbyAiError) {
        if (error.code === "session_cap_reached") {
          const ok = await askSessionCap({
            spentCr: numberDetail(error.details, "spent_cr"),
            capCr: numberDetail(error.details, "cap_cr"),
          });
          if (ok) return finish(await runOnce(true));
        }
        throw new ProviderError(redactText(formatZibbyError(error), secrets), error.status, {
          retryable: isRetryableZibby(error.code),
        });
      }
      const message = error instanceof Error ? error.message : String(error);
      const network = error instanceof TypeError ? "Network or CORS error" : message;
      throw new ProviderError(redactText(network, secrets), null);
    } finally {
      unwatch?.();
    }
  };

  return { complete: (request, hooks) => gate.run(() => send(request, hooks)) };
}
