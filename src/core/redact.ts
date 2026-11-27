import type { CouncilEvent } from "./types.ts";

const SECRET_PATTERNS: readonly RegExp[] = [
  /sk-ant-[A-Za-z0-9_-]+/g,
  /sk-or-[A-Za-z0-9_-]+/g,
  /\bxai-[A-Za-z0-9_-]{8,}/g,
  /\bgsk_[A-Za-z0-9]{16,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{16,}/g,
  /\bghp_[A-Za-z0-9]{16,}/g,
  /\bAIza[0-9A-Za-z_-]{16,}/g,
  /\bsk-[A-Za-z0-9_-]{8,}/g,
  /Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
];

function homeDir(): string | null {
  const runtime = globalThis as { process?: { env?: { HOME?: string } } };
  const home = runtime.process?.env?.HOME;
  if (!home || home.length < 2) return null;
  return home;
}

/**
 * Shortest caller-supplied secret that is replaced verbatim. Real provider keys are far longer;
 * a shorter string (an empty vault slot, a test value, `"sk"`) would rewrite ordinary words in
 * prompts and answers. Known key shapes are still caught by `SECRET_PATTERNS` at any length.
 */
export const MIN_SECRET_LENGTH = 8;

/**
 * Key names whose value is a credential, whatever it looks like. Their string values are masked
 * as a whole (analysis §8.4: key names outside the allowlist). Numbers and booleans stay, so a
 * `maxTokens`-style count is never caught: the match is on the whole name.
 */
export const SECRET_KEY =
  /^(?:x-)?(?:api[-_]?key|apikey|access[-_]?token|refresh[-_]?token|id[-_]?token|token|secret|client[-_]?secret|password|passwd|passphrase|authorization|bearer|cookie|set-cookie|private[-_]?key)$/i;

export function redactText(input: string, secrets: readonly string[] = []): string {
  let out = input;
  const home = homeDir();
  if (home) out = out.split(home).join("~");
  for (const secret of secrets) {
    if (secret.length >= MIN_SECRET_LENGTH) out = out.split(secret).join("[REDACTED]");
  }
  for (const pattern of SECRET_PATTERNS) {
    out = out.replace(pattern, "[REDACTED]");
  }
  out = out.replace(/(--(?:api-key|token))(\s+|=)\S+/gi, "$1$2[REDACTED]");
  return out;
}

/**
 * Redacts every string inside a JSON-like value (config, documents, events): values, object key
 * names too (a key can carry a secret), and the whole value of any `SECRET_KEY` field.
 */
export function redactValue(value: unknown, secrets: readonly string[]): unknown {
  if (typeof value === "string") return redactText(value, secrets);
  if (typeof value === "number" || typeof value === "boolean" || value === null) {
    return value;
  }
  if (Array.isArray(value)) return value.map((item) => redactValue(item, secrets));
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      const masked = SECRET_KEY.test(key) && typeof item === "string" && item !== "";
      // Two keys can scrub to the same name; the later one must not overwrite the earlier.
      const clean = redactText(key, secrets);
      let name = clean;
      for (let n = 2; Object.hasOwn(out, name); n += 1) name = `${clean}#${n}`;
      out[name] = masked ? "[REDACTED]" : redactValue(item, secrets);
    }
    return out;
  }
  return null;
}

export interface ExportOptions {
  /** Include `trace` events. Default false: replay only needs `core`. */
  trace?: boolean;
}

/** One redacted copy of an event. SSE, disk and export all go through this. */
export function redactEvent(event: CouncilEvent, secrets: readonly string[] = []): CouncilEvent {
  return redactValue(event, secrets) as CouncilEvent;
}

/** Redacted NDJSON. Replay and export go through this, not the raw event objects. */
export function exportNdjson(
  events: readonly CouncilEvent[],
  secrets: readonly string[] = [],
  options: ExportOptions = {},
): string {
  const kept = options.trace === true ? events : events.filter((event) => event.cls === "core");
  const lines = kept.map((event) => JSON.stringify(redactEvent(event, secrets)));
  return `${lines.join("\n")}\n`;
}

export const SESSION_KIND = "agent-council/session";
export const SESSION_VERSION = 1;

/** What an export file says about a session. `config` is the key-free profile config. */
export interface SessionExportInput {
  sid: string;
  question: string;
  status: "running" | "completed" | "failed";
  config?: unknown;
  events: readonly CouncilEvent[];
}

export interface SessionExportOptions extends ExportOptions {
  /** Epoch ms. Left out of the file when absent, so exports stay reproducible. */
  exportedAt?: number;
}

/**
 * Redacted `agent-council/session@1` JSON. This is the only place a session document is written
 * for export: the whole document, not just the events, goes through the same scrubber.
 */
export function exportSessionJson(
  input: SessionExportInput,
  secrets: readonly string[] = [],
  options: SessionExportOptions = {},
): string {
  const kept = options.trace === true ? input.events : input.events.filter((event) => event.cls === "core");
  const doc: Record<string, unknown> = {
    kind: SESSION_KIND,
    v: SESSION_VERSION,
    sid: input.sid,
    question: input.question,
    status: input.status,
  };
  if (options.exportedAt !== undefined) doc.exportedAt = options.exportedAt;
  if (input.config !== undefined) doc.config = input.config;
  doc.events = kept;
  return `${JSON.stringify(redactValue(doc, secrets), null, 2)}\n`;
}
