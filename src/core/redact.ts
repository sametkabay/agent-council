import type { CouncilEvent, LiveEvent } from "./types.ts";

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

/** The longest run of key characters that is held back at the end of a stream (a key never needs more). */
const HOLD_BACK_CHARS = 256;
const KEY_CHARS_AT_END = new RegExp(`[A-Za-z0-9_\\-.~+/=]{0,${HOLD_BACK_CHARS}}$`);
/** A prefix of a `Bearer <token>` or `--api-key <value>` that is still waiting for its value. */
const OPEN_PREFIX_AT_END = /(?:\bBearer\s*|--(?:api-key|token)(?:\s+|=)?)$/i;

/**
 * A secret that has started and has no end yet. The hold-back cap above does not apply to these:
 * a key with a known prefix, a `Bearer` token and a `--api-key`/`--token` value are held from their
 * first character until a character that cannot belong to them arrives, however long they run
 * (a JWT is often longer than the cap, and a flag value can carry punctuation).
 */
const OPEN_SECRET_AT_END: readonly RegExp[] = [
  /\b(?:sk-|xai-|gsk_|github_pat_|ghp_|AIza|eyJ)[A-Za-z0-9_\-.]*$/,
  /\bBearer\s+[A-Za-z0-9\-._~+/]*=*$/i,
  /--(?:api-key|token)(?:(?:\s+|=)\S*)?$/i,
];

/**
 * The most text an open secret may hold back. Past this the whole held part is released as one
 * `[REDACTED]` and the rest of that run of non-space characters is dropped as it arrives, so the
 * scan per chunk stays bounded however long the run gets (a real key or JWT is far shorter).
 */
export const MAX_HELD_CHARS = 8192;

/** A dropped run that ends with a prefix still waiting for its value (`Bearer`, `--api-key`, `--token`). */
const OPEN_PREFIX_DROPPED = /(?:Bearer|--(?:api-key|token))=?$/i;

export interface StreamRedactor {
  /** Adds a chunk. Returns the part that is safe to show: no secret in it, whole or in part. */
  push(chunk: string): string;
  /** The end of the stream: everything still held back, scrubbed. */
  flush(): string;
}

/**
 * Redaction for text that arrives in pieces. A key can be cut in two by a chunk boundary, and each
 * half alone looks like nothing, so the tail that could still grow into a secret is held back until
 * the next chunk shows what it is. What is released has been through `redactText` as a whole.
 */
export function createStreamRedactor(secrets: readonly string[] = []): StreamRedactor {
  const literals = secrets.filter((secret) => secret.length >= MIN_SECRET_LENGTH);
  const home = homeDir();
  if (home) literals.push(home);
  let pending = "";

  const safeCut = (): number => {
    let cut = pending.length - (KEY_CHARS_AT_END.exec(pending)?.[0].length ?? 0);
    for (const rule of OPEN_SECRET_AT_END) {
      const started = rule.exec(pending);
      if (started) cut = Math.min(cut, started.index);
    }
    const open = OPEN_PREFIX_AT_END.exec(pending.slice(0, cut));
    if (open) cut -= open[0].length;
    // The end of the text may be the start of a verbatim secret (one with characters a key does not usually have).
    for (const literal of literals) {
      const longest = Math.min(literal.length - 1, pending.length);
      for (let size = longest; size > 0; size -= 1) {
        if (pending.endsWith(literal.slice(0, size))) {
          cut = Math.min(cut, pending.length - size);
          break;
        }
      }
    }
    // A secret that is already whole must not be cut in the middle either.
    let moved = true;
    while (moved) {
      moved = false;
      const spans: Array<[number, number]> = [];
      for (const literal of literals) {
        for (let at = pending.indexOf(literal); at >= 0; at = pending.indexOf(literal, at + 1)) {
          spans.push([at, at + literal.length]);
        }
      }
      for (const pattern of SECRET_PATTERNS) {
        for (const match of pending.matchAll(new RegExp(pattern.source, pattern.flags))) {
          spans.push([match.index, match.index + match[0].length]);
        }
      }
      for (const [start, end] of spans) {
        if (start < cut && cut < end) {
          cut = start;
          moved = true;
        }
      }
    }
    return Math.max(0, cut);
  };

  /**
   * Dropping the rest of an over-long held run. `space`: the held part ended with a prefix still
   * waiting for its value (`Bearer `, `--api-key `), so the whitespace and then the value go.
   * `run`: the non-space characters of the run go. `edge`: the run has ended, but a vault secret
   * that started inside it may still be arriving; the text after the run waits until that is known.
   */
  let swallow: "off" | "space" | "run" | "edge" = "off";
  /** The end of what was dropped, as long as the longest vault secret (to find one that runs past the drop). */
  let dropped = "";
  /** Text after the run while `edge` cannot tell yet whether it finishes a secret. */
  let edge = "";
  const longestLiteral = literals.reduce((most, literal) => Math.max(most, literal.length), 0);
  // Long enough for a vault secret that runs past the drop and for an open prefix at its end.
  const droppedKept = Math.max(longestLiteral - 1, 16);
  const keepDropped = (text: string) => {
    dropped = (dropped + text).slice(-droppedKept);
  };

  /**
   * Text right after a dropped run. A vault secret that started in the run and goes on past it
   * (one with a space in it) loses its rest too. Returns null while that cannot be told yet.
   */
  const afterDrop = (text: string): string | null => {
    const probe = dropped + text;
    const border = dropped.length;
    let skip = 0;
    for (const literal of literals) {
      for (let at = probe.indexOf(literal); at >= 0 && at < border; at = probe.indexOf(literal, at + 1)) {
        if (at + literal.length > border) skip = Math.max(skip, at + literal.length - border);
      }
      // A secret that started in the run and is still arriving.
      for (let size = Math.min(literal.length - 1, probe.length); size > probe.length - border; size -= 1) {
        if (probe.endsWith(literal.slice(0, size))) return null;
      }
    }
    return text.slice(skip);
  };

  const release = (text: string): string => {
    pending += text;
    const cut = safeCut();
    const out = pending.slice(0, cut);
    const held = pending.slice(cut);
    if (held.length > MAX_HELD_CHARS) {
      // Too long to keep scanning: everything held could be a secret, so none of it is shown.
      pending = "";
      dropped = "";
      keepDropped(held);
      swallow = /\s$/.test(held) ? "space" : "run";
      return `${redactText(out, secrets)}[REDACTED]`;
    }
    pending = held;
    return redactText(out, secrets);
  };

  return {
    push(chunk) {
      let rest = chunk;
      while (swallow === "space" || swallow === "run") {
        if (swallow === "space") {
          const blank = /^\s*/.exec(rest)?.[0] ?? "";
          keepDropped(blank);
          rest = rest.slice(blank.length);
          if (rest === "") return "";
          swallow = "run";
        }
        const run = /^\S*/.exec(rest)?.[0] ?? "";
        keepDropped(run);
        rest = rest.slice(run.length);
        if (rest === "") return "";
        // A run that ends with `Bearer` or `--api-key` is still waiting for its value: the gap and the value go too.
        swallow = OPEN_PREFIX_DROPPED.test(dropped) ? "space" : "edge";
        edge = "";
      }
      if (swallow === "edge") {
        edge += rest;
        const kept = afterDrop(edge);
        if (kept === null) return "";
        swallow = "off";
        dropped = "";
        edge = "";
        rest = kept;
      }
      return release(rest);
    },
    flush() {
      // A secret still arriving when the stream ends is not shown either.
      const out = swallow === "edge" ? "" : pending;
      pending = "";
      swallow = "off";
      dropped = "";
      edge = "";
      return redactText(out, secrets);
    },
  };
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
export function redactEvent<E extends LiveEvent>(event: E, secrets: readonly string[] = []): E {
  return redactValue(event, secrets) as E;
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
