import type { AuthMode, ProviderId } from "@/core/config";
import { effectiveAuth, PROVIDERS } from "./providers.ts";
import { buildWire } from "./wire.ts";

/**
 * Model lists and the connection test (ui-ux-v2 §4.3.2). Nothing here ever reads, keeps or
 * returns a response body: a failure is a short `code`, so no provider text, and no key it might
 * echo, can reach a screen, a log or a stored `lastTest`.
 */

export const CONNECTION_TIMEOUT_MS = 20_000;

export const CONNECTION_CODES = [
  "auth",
  "not_found",
  "rate_limit",
  "server",
  "bad_request",
  "network",
  "local_unreachable",
  "timeout",
  "bad_response",
  "no_key",
  "no_base_url",
  "aborted",
] as const;
export type ConnectionCode = (typeof CONNECTION_CODES)[number];

/** Everything one connection call needs. `apiKey` and `headers` come from the vault, per call. */
export interface ConnectionTarget {
  provider: ProviderId;
  baseUrl?: string | undefined;
  auth?: AuthMode | undefined;
  /** `null` or empty is fine only when the endpoint takes no key. */
  apiKey: string | null;
  headers?: Readonly<Record<string, string>> | undefined;
}

export interface ConnectionOptions {
  /** Default `globalThis.fetch`. Tests pass a fake: no test touches the network. */
  fetch?: typeof fetch;
  signal?: AbortSignal;
  /** Default 20 s. */
  timeoutMs?: number;
  /** Default `performance.now`. */
  now?: () => number;
}

export type ModelListResult =
  | { ok: true; models: string[]; listed: boolean }
  | { ok: false; code: ConnectionCode; status?: number };

export type ConnectionResult =
  | { ok: true; ms: number; via: "list" | "chat" }
  | { ok: false; ms: number; code: ConnectionCode; status?: number };

type Unfinished = { ok: true; via: "list" | "chat" } | { ok: false; code: ConnectionCode; status?: number };

const LOOPBACK = /^(?:localhost|127\.0\.0\.1|\[::1\])$/;

function failure(code: ConnectionCode, status?: number): { ok: false; code: ConnectionCode; status?: number } {
  return status === undefined ? { ok: false, code } : { ok: false, code, status };
}

export function codeForStatus(status: number): ConnectionCode {
  if (status === 401 || status === 403) return "auth";
  if (status === 404) return "not_found";
  if (status === 429) return "rate_limit";
  if (status >= 500) return "server";
  return "bad_request";
}

function baseOf(target: ConnectionTarget): string {
  return (target.baseUrl ?? PROVIDERS[target.provider].baseUrl).replace(/\/+$/, "");
}

function isLocal(base: string): boolean {
  try {
    return LOOPBACK.test(new URL(base).hostname);
  } catch {
    return false;
  }
}

function codeForError(error: unknown, base: string): ConnectionCode {
  const name = error instanceof Error ? error.name : "";
  if (name === "TimeoutError") return "timeout";
  if (name === "AbortError") return "aborted";
  return isLocal(base) ? "local_unreachable" : "network";
}

/** The target's own limit plus the caller's cancel signal, in one signal. */
function signalFor(options: ConnectionOptions, timeoutMs: number): AbortSignal {
  const timeout = AbortSignal.timeout(timeoutMs);
  return options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
}

function missingKey(target: ConnectionTarget): boolean {
  return effectiveAuth(target.provider, target.auth) !== "none" && !target.apiKey;
}

/** Headers for a `GET {base}/models`. The key goes in a header, never in the URL. */
function listHeaders(target: ConnectionTarget): Record<string, string> {
  const info = PROVIDERS[target.provider];
  const key = target.apiKey ?? "";
  const extras: Record<string, string> = {};
  const auth = effectiveAuth(target.provider, target.auth);
  if (info.family === "gemini") extras["x-goog-api-key"] = key;
  else if (info.family === "anthropic") extras["x-api-key"] = key;
  else if (auth === "bearer") extras.Authorization = `Bearer ${key}`;
  else if (auth === "x-api-key") extras["x-api-key"] = key;
  const taken = new Set(Object.keys(extras).map((name) => name.toLowerCase()));
  const out: Record<string, string> = { ...extras };
  for (const [name, value] of Object.entries(target.headers ?? {})) {
    if (!taken.has(name.toLowerCase())) out[name] = value;
  }
  return out;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

/** Model ids out of a provider's list reply, or `null` when the reply has no list at all. */
function readModelList(provider: ProviderId, raw: unknown): string[] | null {
  const data = record(raw);
  if (PROVIDERS[provider].family === "gemini") {
    if (!Array.isArray(data.models)) return null;
    return data.models
      .map((item) => record(item))
      .filter((item) => !Array.isArray(item.supportedGenerationMethods) || item.supportedGenerationMethods.includes("generateContent"))
      .map((item) => String(item.name ?? "").replace(/^models\//, ""))
      .filter((id) => id !== "")
      .sort();
  }
  if (!Array.isArray(data.data)) return null;
  return data.data
    .map((item) => String(record(item).id ?? ""))
    .filter((id) => id !== "")
    .sort();
}

/**
 * The model ids a provider offers. `listed: false` means this provider does not list models at
 * all (Anthropic), which is not an error: the form hides the button and asks for a typed id.
 * Never throws.
 */
export async function fetchModels(target: ConnectionTarget, options: ConnectionOptions = {}): Promise<ModelListResult> {
  const info = PROVIDERS[target.provider];
  if (!info.listsModels) return { ok: true, models: [], listed: false };
  const base = baseOf(target);
  if (base === "") return failure("no_base_url");
  if (missingKey(target)) return failure("no_key");
  const doFetch = options.fetch ?? globalThis.fetch.bind(globalThis);
  try {
    const res = await doFetch(`${base}/models`, {
      method: "GET",
      headers: listHeaders(target),
      signal: signalFor(options, options.timeoutMs ?? CONNECTION_TIMEOUT_MS),
    });
    if (!res.ok) return failure(codeForStatus(res.status), res.status);
    const models = readModelList(target.provider, await res.json().catch(() => null));
    return models === null ? failure("bad_response") : { ok: true, models, listed: true };
  } catch (error) {
    return failure(codeForError(error, base));
  }
}

const PROBE_SYSTEM = "Reply with one word.";
const PROBE_USER = "ping";

/** A reply that says "this endpoint has no usable model list", so the test tries a chat call. */
function listUnavailable(result: ModelListResult): boolean {
  if (result.ok) return !result.listed || result.models.length === 0;
  // 404/405/501 on the list path: the endpoint just has no `/models`. Auth and network errors are real.
  return result.code === "bad_response" || result.status === 404 || result.status === 405 || result.status === 501;
}

/**
 * Tests one connection. First the free path: the provider's model list, and the model id must be
 * in it. When the provider gives no list, one chat call capped at a single token. The whole test
 * shares one 20 s limit. Returns the elapsed time either way, and never throws.
 */
export async function testConnection(
  target: ConnectionTarget,
  model: string,
  options: ConnectionOptions = {},
): Promise<ConnectionResult> {
  const now = options.now ?? (() => performance.now());
  const started = now();
  const done = (result: Unfinished): ConnectionResult => ({ ...result, ms: Math.round(now() - started) });
  const base = baseOf(target);
  if (base === "") return done(failure("no_base_url"));
  if (missingKey(target)) return done(failure("no_key"));
  // One deadline for the list and the chat call together.
  const shared: ConnectionOptions = { ...options, signal: signalFor(options, options.timeoutMs ?? CONNECTION_TIMEOUT_MS) };

  const list = await fetchModels(target, shared);
  if (list.ok && list.listed && list.models.length > 0) {
    return list.models.includes(model) ? done({ ok: true, via: "list" }) : done(failure("not_found"));
  }
  if (!listUnavailable(list) && !list.ok) return done(failure(list.code, list.status));

  const doFetch = options.fetch ?? globalThis.fetch.bind(globalThis);
  let wire: ReturnType<typeof buildWire>;
  try {
    wire = buildWire({
      provider: target.provider,
      model,
      apiKey: target.apiKey ?? "",
      baseUrl: target.baseUrl,
      auth: target.auth,
      headers: target.headers,
      system: PROBE_SYSTEM,
      user: PROBE_USER,
      maxTokens: 1,
    });
    const res = await doFetch(wire.url, {
      method: "POST",
      headers: wire.headers,
      body: JSON.stringify(wire.body),
      ...(shared.signal ? { signal: shared.signal } : {}),
    });
    return res.ok ? done({ ok: true, via: "chat" }) : done(failure(codeForStatus(res.status), res.status));
  } catch (error) {
    return done(failure(codeForError(error, base)));
  }
}
