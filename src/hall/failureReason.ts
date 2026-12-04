import type { MessageKey } from "@/i18n";

/**
 * A failed call's message told in a few plain words (ui-ux-v3 §4.6, B6). The engine writes the message
 * as "<call> failed: <reason>" and the provider client writes the reason as "HTTP 400: <snippet>",
 * "Timed out after 60s", "Network or CORS error" or "No API key for <ref>". This reads those and
 * nothing else: it never makes up a cause the message does not name.
 */
export type FailureKind =
  | "model_not_found"
  | "request_rejected"
  | "key_rejected"
  | "key_missing"
  | "endpoint_not_found"
  | "timeout"
  | "rate_limited"
  | "insufficient_credits"
  | "provider_error"
  | "network"
  | "other";

export interface FailureReason {
  kind: FailureKind;
  /** The HTTP status the message names, when it names one. */
  status: number | null;
}

/**
 * The plain words a seat names its failure with (ui-ux-v4 §4.1). `other` has none: it is named by its
 * HTTP status instead, or not at all, so the card never invents a cause.
 */
export const FAILURE_WORD: Record<Exclude<FailureKind, "other" | "provider_error">, MessageKey> = {
  model_not_found: "stage_reason_modelNotFound",
  request_rejected: "stage_reason_requestRejected",
  key_rejected: "stage_reason_keyRejected",
  key_missing: "stage_reason_keyMissing",
  endpoint_not_found: "stage_reason_endpointNotFound",
  timeout: "stage_reason_timeout",
  rate_limited: "stage_reason_rateLimited",
  insufficient_credits: "stage_reason_insufficientCredits",
  network: "stage_reason_network",
};

const HTTP_STATUS = /\bHTTP (\d{3})\b/;
/** A reply that names the model as missing or unusable. */
const MODEL_NAMED =
  /model_not_found|(?:unknown|invalid|no such|unsupported)[ _]model|\b(?:model|deployment)\b[\s\S]{0,60}?(?:not found|does not exist|not exist|unknown|invalid|unavailable|not supported|decommission|deprecated)/i;
const TIMEOUT_WORDS = /timed? ?out|timeout/i;
const NETWORK_WORDS = /network|cors|failed to fetch|fetch failed|load failed|connection/i;
const MISSING_KEY = /^No API key|^No value for the/i;
/** Zibby `insufficient_credits` (HTTP 402) — not the session spending cap. */
const INSUFFICIENT_CREDITS = /insufficient_credits|not enough(?:\s+\w+)*\s+credits|\/credits/i;

/** The failure's kind and status, from the message of a `call.failed` or `session.failed` event. */
export function classifyFailure(message: string): FailureReason {
  const found = HTTP_STATUS.exec(message);
  const status = found ? Number(found[1]) : null;
  if (status !== null) {
    if (status === 401 || status === 403) return { kind: "key_rejected", status };
    // OpenAI and its gateways answer an unknown model with a 404 that names it; a bare 404 is the address.
    if (status === 404) return { kind: MODEL_NAMED.test(message) ? "model_not_found" : "endpoint_not_found", status };
    if (status === 408) return { kind: "timeout", status };
    if (status === 429) return { kind: "rate_limited", status };
    // Zibby bills credits on the host; 402 with a credit top-up cue is not a generic "other".
    if (status === 402 && INSUFFICIENT_CREDITS.test(message)) return { kind: "insufficient_credits", status };
    if (status >= 500) return { kind: "provider_error", status };
    // A 400 is the request's fault. Providers answer every bad request with `invalid_request`, so only a
    // message that also names the model says it is the model; any other 400 is a plain rejected request.
    if (status === 400) return { kind: MODEL_NAMED.test(message) ? "model_not_found" : "request_rejected", status };
    return { kind: "other", status };
  }
  const reason = message.replace(/^.*? failed: /, "");
  if (MISSING_KEY.test(reason)) return { kind: "key_missing", status: null };
  if (TIMEOUT_WORDS.test(reason)) return { kind: "timeout", status: null };
  if (NETWORK_WORDS.test(reason)) return { kind: "network", status: null };
  if (INSUFFICIENT_CREDITS.test(reason)) return { kind: "insufficient_credits", status: null };
  return { kind: "other", status: null };
}
