import * as v from "valibot";
import { parseConfig, type CouncilProfileConfig } from "./config.ts";
import { redactEvent, redactValue, SESSION_KIND, SESSION_VERSION } from "./redact.ts";
import { replaySession } from "./replay.ts";
import type { CouncilEvent, EventType } from "./types.ts";
import { LIMITS } from "./types.ts";

/** An import file bigger than this is refused before it is parsed. */
export const MAX_IMPORT_CHARS = 25_000_000;
export const MAX_IMPORT_EVENTS = 100_000;

const EVENT_TYPES = [
  "session.created",
  "session.started",
  "session.completed",
  "session.failed",
  "session.resumed",
  "phase.started",
  "phase.completed",
  "call.started",
  "call.completed",
  "call.failed",
  "call.retry",
  "call.delta",
  "call.raw",
  "call.stderr",
  "parse.succeeded",
  "parse.failed",
  "parse.repair",
  "answer.submitted",
  "critique.submitted",
  "revision.submitted",
  "scores.computed",
  "ranking.final",
  "referee.summary.started",
  "referee.summary.completed",
  "referee.summary.failed",
  "referee.summary.skipped",
  "log",
] as const satisfies readonly EventType[];

// Fails to compile when `EventType` gains a member this list does not know.
const exhaustive: Exclude<EventType, (typeof EVENT_TYPES)[number]> extends never ? true : never = true;
void exhaustive;

const Count = v.pipe(v.number(), v.integer(), v.minValue(0));

const EnvelopeSchema = v.object({
  v: v.literal(1),
  sid: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
  seq: v.pipe(v.number(), v.integer(), v.minValue(1)),
  ts: v.number(),
  t: v.pipe(v.number(), v.minValue(0)),
  type: v.picklist(EVENT_TYPES),
  cls: v.picklist(["core", "trace"]),
  lvl: v.picklist(["debug", "info", "warn", "error"]),
  round: v.nullable(Count),
  phase: v.nullable(v.picklist(["answer", "critique", "revise", "referee", "score"])),
  seat: v.nullable(v.union([Count, v.literal("hakem")])),
  call: v.nullable(v.string()),
  att: v.nullable(Count),
  parent: v.nullable(Count),
  data: v.record(v.string(), v.unknown()),
});

const RankedSeatSchema = v.object({
  seat: Count,
  median: v.number(),
  borda: v.number(),
  votes: v.number(),
});

const VoteSchema = v.object({ targetLabel: v.string(), score: v.number(), issue: v.string() });
const DecisionSchema = v.object({
  targetLabel: v.string(),
  verdict: v.picklist(["accept", "partial", "reject"]),
  reason: v.string(),
});

/** Data the replay reducer reads. Other events keep free-form data. */
const DATA_SCHEMAS: Partial<Record<EventType, v.GenericSchema>> = {
  "session.created": v.looseObject({
    question: v.string(),
    seed: v.number(),
    config: v.looseObject({
      agentCount: v.pipe(v.number(), v.integer(), v.minValue(LIMITS.minAgents), v.maxValue(LIMITS.maxAgents)),
    }),
  }),
  "answer.submitted": v.looseObject({ text: v.string() }),
  // Optional: a call cut short keeps what it streamed. Older logs have neither field.
  "call.failed": v.looseObject({
    partialText: v.optional(v.string()),
    partialReasoning: v.optional(v.string()),
  }),
  "revision.submitted": v.looseObject({
    decisions: v.array(DecisionSchema),
    text: v.string(),
    diffRatio: v.number(),
  }),
  "critique.submitted": v.looseObject({ voterLabel: v.string(), votes: v.array(VoteSchema) }),
  "scores.computed": v.looseObject({
    round: Count,
    table: v.array(RankedSeatSchema),
    w: v.nullable(v.number()),
  }),
  "ranking.final": v.looseObject({ ranking: v.array(RankedSeatSchema), winnerSeat: Count }),
  "referee.summary.skipped": v.looseObject({ reason: v.string() }),
  "referee.summary.completed": v.looseObject({ text: v.string() }),
  "referee.summary.failed": v.looseObject({ reason: v.string() }),
  "session.failed": v.looseObject({ code: v.string(), message: v.string() }),
};

const LabelsSchema = v.looseObject({
  labels: v.array(v.object({ seat: Count, label: v.string() })),
});

const SessionDocSchema = v.looseObject({
  kind: v.literal(SESSION_KIND),
  v: v.literal(SESSION_VERSION),
  sid: v.optional(v.string()),
  config: v.optional(v.unknown()),
  events: v.array(v.unknown()),
});

const DemoDocSchema = v.looseObject({
  kind: v.literal("agent-council/demo-session"),
  v: v.literal(1),
  events: v.array(v.unknown()),
});

export interface ImportedSession {
  format: "ndjson" | "json" | "demo";
  sid: string;
  question: string;
  status: "running" | "completed" | "failed";
  /** Parsed from the file's `config` when it validates. Never required. */
  config: CouncilProfileConfig | null;
  events: CouncilEvent[];
}

export type ImportResult = { ok: true; session: ImportedSession } | { ok: false; issues: string[] };

function fail(message: string): ImportResult {
  return { ok: false, issues: [message] };
}

function firstIssue(issues: ReadonlyArray<{ message: string; path?: ReadonlyArray<{ key?: unknown }> | undefined }>): string {
  const head = issues[0];
  if (!head) return "invalid";
  const where = (head.path ?? []).map((item) => String(item.key)).join(".");
  return where === "" ? head.message : `${where}: ${head.message}`;
}

/** Validates events one by one, so a bad file names the `seq` or position that broke it. */
export function validateEvents(raw: readonly unknown[]): { ok: true; events: CouncilEvent[] } | { ok: false; issues: string[] } {
  if (raw.length > MAX_IMPORT_EVENTS) return { ok: false, issues: [`too many events (max ${MAX_IMPORT_EVENTS})`] };
  const events: CouncilEvent[] = [];
  for (const [index, item] of raw.entries()) {
    const parsed = v.safeParse(EnvelopeSchema, item);
    if (!parsed.success) return { ok: false, issues: [`event ${index + 1}: ${firstIssue(parsed.issues)}`] };
    const event = parsed.output as CouncilEvent;
    const dataSchema =
      event.type === "phase.started" && event.phase === "critique" ? LabelsSchema : DATA_SCHEMAS[event.type];
    if (dataSchema) {
      const data = v.safeParse(dataSchema, event.data);
      if (!data.success) {
        return { ok: false, issues: [`event ${index + 1} (${event.type}): data.${firstIssue(data.issues)}`] };
      }
    }
    const previous = events.at(-1);
    if (previous) {
      if (event.seq <= previous.seq) return { ok: false, issues: [`event ${index + 1}: seq must rise`] };
      if (event.sid !== previous.sid) return { ok: false, issues: [`event ${index + 1}: sid changes inside one file`] };
    }
    events.push(event);
  }
  return { ok: true, events };
}

function parseJsonLines(text: string): { ok: true; rows: unknown[] } | { ok: false; issue: string } {
  const rows: unknown[] = [];
  const lines = text.split("\n");
  for (const [index, line] of lines.entries()) {
    if (line.trim() === "") continue;
    try {
      rows.push(JSON.parse(line));
    } catch {
      return { ok: false, issue: `line ${index + 1} is not JSON` };
    }
  }
  return { ok: true, rows };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function finish(
  format: ImportedSession["format"],
  events: CouncilEvent[],
  config: unknown,
  secrets: readonly string[],
): ImportResult {
  if (events.length === 0) return fail("the file has no events");
  // An imported file is untrusted: it is scrubbed again before anything keeps it.
  const clean = events.map((event) => redactEvent(event, secrets));
  const state = replaySession(clean);
  if (state.sid === "") return fail("the log has no session.created event");
  // The config is untrusted too: scrub it, then run the same gate as a stored config
  // (secret-like values and cross checks). A config that fails the gate is dropped.
  const parsedConfig = config === undefined ? null : parseConfig(redactValue(config, secrets));
  return {
    ok: true,
    session: {
      format,
      sid: state.sid,
      question: state.question,
      status: state.status,
      config: parsedConfig && parsedConfig.ok ? parsedConfig.config : null,
      events: clean,
    },
  };
}

/**
 * Reads an exported file: `agent-council/session@1` JSON, NDJSON (one event per line) or a
 * `agent-council/demo-session` recording. Everything is checked with valibot; nothing is run.
 */
export function importSession(text: string, secrets: readonly string[] = []): ImportResult {
  if (text.length > MAX_IMPORT_CHARS) return fail("the file is too large");
  const trimmed = text.trim();
  if (trimmed === "") return fail("the file is empty");

  let whole: unknown;
  try {
    whole = JSON.parse(trimmed);
  } catch {
    whole = undefined;
  }

  if (isRecord(whole) && typeof whole.kind === "string") {
    const isDemo = whole.kind === "agent-council/demo-session";
    const doc = v.safeParse(isDemo ? DemoDocSchema : SessionDocSchema, whole);
    if (!doc.success) {
      return fail(whole.kind === SESSION_KIND || isDemo ? firstIssue(doc.issues) : "unsupported file kind");
    }
    const checked = validateEvents(doc.output.events);
    if (!checked.ok) return { ok: false, issues: checked.issues };
    const config = isDemo ? undefined : (doc.output as { config?: unknown }).config;
    return finish(isDemo ? "demo" : "json", checked.events, config, secrets);
  }

  const rows = isRecord(whole) ? { ok: true as const, rows: [whole] } : parseJsonLines(trimmed);
  if (!rows.ok) return fail(rows.issue);
  const checked = validateEvents(rows.rows);
  if (!checked.ok) return { ok: false, issues: checked.issues };
  return finish("ndjson", checked.events, undefined, secrets);
}
