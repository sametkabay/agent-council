import type { CouncilProfile, ProviderId } from "@/core/config";
import { createStreamRedactor, redactText } from "@/core/redact";
import type { ModelCallHooks, ModelClient, ModelRequest, ModelResponse, ModelUsage } from "@/core/types";
import { buildPrompt, parseReply } from "./format.ts";
import { effectiveAuth, keyRefOf, PROVIDERS } from "./providers.ts";
import { readSse } from "./sse.ts";
import { buildWire, mergeUsage, readReasoning, readStreamEvent, readUsage, readWire } from "./wire.ts";

export interface HttpModelOptions {
  profiles: readonly CouncilProfile[];
  /** Profile id per seat. */
  seats: readonly string[];
  /**
   * The key in a vault slot (`keyRef`), or `null`. Called per request, so a key is never copied
   * here. A preset's `keyRef` is its provider id; a custom endpoint has its own.
   */
  getKey: (keyRef: string) => string | null;
  /** The values for a profile's extra header names. Called per request, like `getKey`. */
  getHeaders?: (keyRef: string, names: readonly string[]) => Record<string, string>;
  /** Every key held, so an error from one provider is scrubbed of the others' keys too. */
  secrets?: () => readonly string[];
  /** Default `globalThis.fetch`. Tests pass a fake: no test touches the network. */
  fetch?: typeof fetch;
  /** Per call. Default 240 s (analiz §5.5). */
  timeoutMs?: number;
  /** In-flight calls at once. Default 4 (analiz §5.5). */
  concurrency?: number;
  /**
   * Tells the client the tab came back after being hidden for a while (`hiddenAt`: epoch ms). A stream
   * that was open and heard nothing the whole time is taken for dead and ended as a retryable failure,
   * so the engine retries it instead of the session waiting out the call timeout. Returns an unsubscribe.
   */
  onResume?: (listener: (away: { hiddenAt: number }) => void) => () => void;
  /** Silence on an open stream, in ms, after which a return from a hidden tab ends it. Default 30 s. */
  deadAfterMs?: number;
  /** Called when a return from a hidden tab ends a silent open stream, so the UI can say it is being retried. */
  onDeadStream?: () => void;
}

export const DEFAULT_TIMEOUT_MS = 240_000;
export const DEFAULT_CONCURRENCY = 4;
export const DEFAULT_DEAD_AFTER_MS = 30_000;

class Gate {
  private active = 0;
  private readonly waiting: Array<() => void> = [];
  constructor(private readonly limit: number) {}

  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.active >= this.limit) {
      // The finishing call hands its slot over, so the count never exceeds the limit.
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

/** An error that already went through `redactText` with the key in hand. */
export class ProviderError extends Error {
  readonly status: number | null;
  /** False for a failure a new attempt cannot fix (bad key or request, missing key). The engine skips the retry. */
  readonly retryable: boolean;
  /** What the provider's `Retry-After` asked for, in ms. */
  readonly retryAfterMs: number | null;
  constructor(
    message: string,
    status: number | null,
    options: { retryable?: boolean; retryAfterMs?: number | null } = {},
  ) {
    super(message);
    this.name = "ProviderError";
    this.status = status;
    this.retryable = options.retryable ?? isRetryableStatus(status);
    this.retryAfterMs = options.retryAfterMs ?? null;
  }
}

/** Transient HTTP statuses. No status means network, timeout or a broken stream: all worth another try. */
export function isRetryableStatus(status: number | null): boolean {
  if (status === null) return true;
  return status === 408 || status === 425 || status === 429 || status >= 500;
}

/** `Retry-After` is whole seconds or an HTTP date. Returns ms, or null when absent or unreadable. */
export function parseRetryAfter(value: string | null, now: number = Date.now()): number | null {
  if (value === null) return null;
  const text = value.trim();
  if (text === "") return null;
  if (/^\d+$/.test(text)) return Number(text) * 1000;
  const at = Date.parse(text);
  return Number.isNaN(at) ? null : Math.max(0, at - now);
}

function describeHttp(status: number, body: string, secrets: readonly string[]): string {
  // An auth failure body may echo a masked key. Say what it means and leave the body out.
  if (status === 401 || status === 403) {
    return `HTTP ${status}: the provider rejected the API key`;
  }
  const snippet = redactText(body.replace(/\s+/g, " ").slice(0, 180), secrets);
  return `HTTP ${status}${snippet ? `: ${snippet}` : ""}`;
}

/** A server that cannot stream answers `stream: true` with one of these. */
const STREAM_REFUSED: ReadonlySet<number> = new Set([400, 405, 415, 422, 501]);

interface Streamed {
  text: string;
  reasoning: string;
  usage: ModelUsage | undefined;
}

/**
 * Reads a streamed reply to the end. Every piece goes to `onDelta` through a stream redactor, so a
 * key cut in two by a chunk boundary never shows, whole or in part. A stream that stops before the
 * provider said it was done is an error, never a shorter answer.
 */
async function readStream(
  provider: ProviderId,
  body: ReadableStream<Uint8Array>,
  signal: AbortSignal,
  secrets: readonly string[],
  onDelta: NonNullable<ModelCallHooks["onDelta"]>,
): Promise<Streamed> {
  const textGuard = createStreamRedactor(secrets);
  const reasoningGuard = createStreamRedactor(secrets);
  let text = "";
  let reasoning = "";
  let usage: ModelUsage | undefined;
  let finished = false;
  let failure: string | null = null;
  try {
    for await (const event of readSse(body, signal)) {
      const step = readStreamEvent(provider, event.event, event.data);
      if (step.error !== undefined) {
        failure = step.error;
        break;
      }
      if (step.usage) usage = mergeUsage(usage, step.usage);
      if (step.reasoning) {
        reasoning += step.reasoning;
        const safe = reasoningGuard.push(step.reasoning);
        if (safe !== "") onDelta({ reasoning: safe });
      }
      if (step.text) {
        text += step.text;
        const safe = textGuard.push(step.text);
        if (safe !== "") onDelta({ text: safe });
      }
      if (step.done) finished = true;
      if (step.last) break;
    }
  } finally {
    // What was held back at the end is released scrubbed, also when the stream broke.
    const restReasoning = reasoningGuard.flush();
    if (restReasoning !== "") onDelta({ reasoning: restReasoning });
    const restText = textGuard.flush();
    if (restText !== "") onDelta({ text: restText });
  }
  if (failure !== null) throw new ProviderError(`The provider reported an error in the stream (${redactText(failure, secrets)})`, null);
  if (!finished) throw new ProviderError("The stream ended before the reply was complete", null);
  return { text, reasoning, usage };
}

export function createHttpModel(options: HttpModelOptions): ModelClient {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const gate = new Gate(Math.max(1, options.concurrency ?? DEFAULT_CONCURRENCY));
  const byId = new Map(options.profiles.map((profile) => [profile.id, profile]));

  const profileFor = (request: ModelRequest): CouncilProfile => {
    const id = request.seat === "hakem" ? request.hakemProfileId : options.seats[request.seat];
    const profile = id === undefined ? undefined : byId.get(id);
    if (!profile) throw new ProviderError("No model profile for this call", null, { retryable: false });
    return profile;
  };

  const send = async (request: ModelRequest, hooks: ModelCallHooks | undefined): Promise<ModelResponse> => {
    const profile = profileFor(request);
    const keyRef = keyRefOf(profile);
    const noKey = effectiveAuth(profile.provider, profile.auth) === "none";
    const apiKey = noKey ? "" : options.getKey(keyRef);
    if (apiKey === null || (apiKey === "" && !noKey)) {
      throw new ProviderError(`No API key for ${keyRef}`, null, { retryable: false });
    }
    const names = profile.headerNames ?? [];
    const headers = names.length > 0 ? (options.getHeaders?.(keyRef, names) ?? {}) : {};
    const missing = names.find((name) => headers[name] === undefined);
    if (missing !== undefined) throw new ProviderError(`No value for the ${missing} header`, null, { retryable: false });
    const secrets = [apiKey, ...Object.values(headers), ...(options.secrets?.() ?? [])];
    const prompt = buildPrompt(request);
    const build = (stream: boolean) => {
      try {
        return buildWire({
          provider: profile.provider,
          model: profile.model,
          apiKey,
          baseUrl: profile.baseUrl,
          auth: profile.auth,
          headers,
          system: prompt.system,
          user: prompt.user,
          stream,
        });
      } catch (error) {
        throw new ProviderError(error instanceof Error ? error.message : "Bad model profile", null, { retryable: false });
      }
    };
    const limit = profile.timeoutSec === undefined ? timeoutMs : profile.timeoutSec * 1000;
    const timeout = AbortSignal.timeout(limit);
    const revive = new AbortController();
    const signal = AbortSignal.any([...(hooks?.signal ? [hooks.signal] : []), timeout, revive.signal]);
    // The tab went away and came back while the open stream stayed silent: the connection is dead.
    let lastActivity = Date.now();
    let streamOpen = false;
    let revived = false;
    const deadAfterMs = options.deadAfterMs ?? DEFAULT_DEAD_AFTER_MS;
    const unwatch = options.onResume?.((away) => {
      if (!streamOpen || revived || lastActivity > away.hiddenAt || Date.now() - lastActivity < deadAfterMs) return;
      revived = true;
      options.onDeadStream?.();
      revive.abort();
    });
    const listener = hooks?.onDelta;
    const onDelta: typeof listener = listener
      ? (delta) => {
          lastActivity = Date.now();
          listener(delta);
        }
      : undefined;
    // Gemini is called in one piece. Everyone else streams when someone is listening.
    let streaming = onDelta !== undefined && PROVIDERS[profile.provider].family !== "gemini";
    try {
      const doFetch = options.fetch ?? globalThis.fetch.bind(globalThis);
      const call = (stream: boolean) => {
        const wire = build(stream);
        return doFetch(wire.url, {
          method: "POST",
          headers: wire.headers,
          body: JSON.stringify(wire.body),
          signal,
        });
      };
      let res = await call(streaming);
      // A server that does not know `stream` says so with a client error: ask again in one piece.
      if (streaming && STREAM_REFUSED.has(res.status)) {
        await res.text().catch(() => "");
        streaming = false;
        res = await call(false);
      }
      if (!res.ok) {
        const body = await res.text().catch(() => "");
        throw new ProviderError(describeHttp(res.status, body, secrets), res.status, {
          retryAfterMs: parseRetryAfter(res.headers.get("retry-after")),
        });
      }
      const isStream = streaming && res.body !== null && /text\/event-stream/i.test(res.headers.get("content-type") ?? "");
      if (isStream && onDelta !== undefined && res.body !== null) {
        streamOpen = true;
        lastActivity = Date.now();
        const streamed = await readStream(profile.provider, res.body, signal, secrets, onDelta);
        const reply = parseReply(request, streamed.text);
        return {
          ...reply,
          ...(streamed.reasoning === "" ? {} : { reasoning: streamed.reasoning }),
          ...(streamed.usage === undefined ? {} : { usage: streamed.usage }),
        };
      }
      // Not a stream after all (the server ignored `stream`): the whole reply is in the body.
      const raw: unknown = await res.json();
      const reply = parseReply(request, readWire(profile.provider, raw));
      const reasoning = readReasoning(profile.provider, raw);
      const usage = readUsage(profile.provider, raw);
      return { ...reply, ...(reasoning === "" ? {} : { reasoning }), ...(usage === undefined ? {} : { usage }) };
    } catch (error) {
      if (revived && !hooks?.signal?.aborted) {
        throw new ProviderError("Connection lost while the tab was hidden", null);
      }
      if (error instanceof ProviderError) throw error;
      if (error instanceof Error && error.name === "TimeoutError") {
        throw new ProviderError(`Timed out after ${Math.round(limit / 1000)}s`, null);
      }
      if (hooks?.signal?.aborted) throw new ProviderError("Cancelled", null, { retryable: false });
      const message = error instanceof Error ? error.message : String(error);
      const network = error instanceof TypeError ? "Network or CORS error" : message;
      throw new ProviderError(redactText(network, secrets), null);
    } finally {
      unwatch?.();
    }
  };

  return { complete: (request, hooks) => gate.run(() => send(request, hooks)) };
}
