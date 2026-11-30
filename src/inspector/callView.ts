import { diffRatio } from "@/core/diff";
import type { RankedSeat } from "@/core/rank";
import type { CouncilEvent, CritiqueDecision, EventPhase, ScoreVote } from "@/core/types";

export type CallOutcome = "completed" | "failed" | "pending";

export interface CallAttemptView {
  att: number;
  /** `seq` of the `call.started` event. */
  seq: number;
  prompt: string;
  repair: boolean;
  /** Streamed chunks in order. Empty when the log has no `call.delta` events (trace-free). */
  deltas: string[];
  /** The deltas joined. */
  streamed: string;
  /**
   * What a cut-short attempt had streamed, from `call.failed` (`partialText`). It is the reply in one
   * piece for a log that kept no `call.delta`; null when the attempt did not fail mid-reply.
   */
  partial: string | null;
  /** What the model thought before it answered: the completed call's record, or the streamed pieces. Null when it did not think. */
  reasoning: string | null;
  /** Raw model output from `call.raw`, when the log kept trace events. */
  raw: string | null;
  stderr: string | null;
  outcome: CallOutcome;
  chars: number | null;
  error: string | null;
  durationMs: number | null;
}

export interface ParseStepView {
  seq: number;
  att: number | null;
  kind: "succeeded" | "failed" | "repair";
  issues: string[];
  reason: string | null;
}

/** What the repair changed: the new instruction in the prompt and the shift in the output. */
export interface RepairDiffView {
  reason: string;
  /** Issues the first attempt was rejected for. */
  failedIssues: string[];
  fromAtt: number;
  toAtt: number;
  /** The text the repair prompt added after the first prompt; null when it was rewritten. */
  promptAddition: string | null;
  /** 0 identical, 1 nothing in common (word level, same measure as revision diffs). */
  promptDiffRatio: number;
  before: string | null;
  after: string | null;
  /** Null when either raw output is missing. */
  rawDiffRatio: number | null;
}

export interface CallOutputView {
  /** `answer.submitted` or `revision.submitted` text, or the referee summary. */
  text: string | null;
  decisions: CritiqueDecision[];
  votes: ScoreVote[];
  voterLabel: string | null;
  diffRatio: number | null;
  /** Referee summary outcome, when this is the referee call. */
  summary: { state: "completed" | "failed"; detail: string } | null;
}

export interface CallScoresView {
  round: number;
  table: RankedSeat[];
  w: number | null;
  /** The seat's own row, when the call belongs to a seat. */
  own: RankedSeat | null;
}

export interface CallMetrics {
  attempts: number;
  retries: number;
  repairs: number;
  durationMs: number | null;
  chars: number | null;
  deltaChunks: number;
  eventCount: number;
}

export interface CallView {
  call: string;
  phase: EventPhase | null;
  round: number | null;
  seat: number | "hakem" | null;
  attempts: CallAttemptView[];
  parse: ParseStepView[];
  repair: RepairDiffView | null;
  output: CallOutputView;
  scores: CallScoresView | null;
  metrics: CallMetrics;
  /** `seq` of every event of this call, for jumping from the inspector to the log. */
  seqs: number[];
}

export interface CallListItem {
  call: string;
  phase: EventPhase | null;
  round: number | null;
  seat: number | "hakem" | null;
  outcome: CallOutcome;
  attempts: number;
  firstSeq: number;
}

/** The measured time of a finished attempt. Recordings made before it was written have none, and a zero is not a time either. */
export function latencyOf(event: Pick<CouncilEvent, "data">): number | null {
  const value = event.data.latencyMs;
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

/** The clock between two events as a time. No time passed (a recording that kept one instant for every event) is no time: `null`, never 0. */
export function clockMs(start: number | undefined, end: number | undefined): number | null {
  if (start === undefined || end === undefined) return null;
  const ms = end - start;
  return Number.isFinite(ms) && ms > 0 ? ms : null;
}

function text(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function list<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

/** Calls in the order they first appear in the log. */
export function listCalls(events: readonly CouncilEvent[]): CallListItem[] {
  const items = new Map<string, CallListItem>();
  for (const event of events) {
    if (event.call === null) continue;
    let item = items.get(event.call);
    if (!item) {
      item = {
        call: event.call,
        phase: event.phase,
        round: event.round,
        seat: event.seat,
        outcome: "pending",
        attempts: 0,
        firstSeq: event.seq,
      };
      items.set(event.call, item);
    }
    if (event.type === "call.started") item.attempts += 1;
    if (event.type === "call.completed") item.outcome = "completed";
    if (event.type === "call.failed" && item.outcome !== "completed") item.outcome = "failed";
    // A retry after a failure wins over the earlier failure; a later success wins over both.
    if (event.type === "call.started" && item.outcome === "failed") item.outcome = "pending";
  }
  return [...items.values()];
}

function buildRepair(attempts: CallAttemptView[], parse: ParseStepView[]): RepairDiffView | null {
  const repair = parse.find((step) => step.kind === "repair");
  if (!repair) return null;
  const failed = parse.find((step) => step.kind === "failed" && step.seq < repair.seq);
  const first = attempts[0];
  const last = attempts.at(-1);
  if (!first || !last || first === last) return null;
  const addition = last.prompt.startsWith(first.prompt) ? last.prompt.slice(first.prompt.length).trim() : null;
  return {
    reason: repair.reason ?? "",
    failedIssues: failed?.issues ?? [],
    fromAtt: first.att,
    toAtt: last.att,
    promptAddition: addition === "" ? null : addition,
    promptDiffRatio: diffRatio(first.prompt, last.prompt),
    before: first.raw,
    after: last.raw,
    rawDiffRatio: first.raw !== null && last.raw !== null ? diffRatio(first.raw, last.raw) : null,
  };
}

/**
 * Everything one model call shows in the inspector, from the event list alone: prompt, stream,
 * raw output, parse results with the repair diff, decisions, scores and metrics. Works on
 * `core`-only logs too; the trace parts are then empty. Returns null for an unknown call.
 */
export function buildCallView(events: readonly CouncilEvent[], call: string): CallView | null {
  const own = events.filter((event) => event.call === call);
  const head = own[0];
  if (!head) return null;

  const attempts = new Map<number, CallAttemptView>();
  const started = new Map<number, number>();
  const attemptOf = (att: number | null): CallAttemptView | null => (att === null ? null : (attempts.get(att) ?? null));
  const parse: ParseStepView[] = [];
  const output: CallOutputView = {
    text: null,
    decisions: [],
    votes: [],
    voterLabel: null,
    diffRatio: null,
    summary: null,
  };
  let retries = 0;

  for (const event of own) {
    const data = event.data;
    const attempt = attemptOf(event.att);
    switch (event.type) {
      case "call.started": {
        const att = event.att ?? attempts.size + 1;
        attempts.set(att, {
          att,
          seq: event.seq,
          prompt: text(data.prompt) ?? "",
          repair: data.repair === true,
          deltas: [],
          streamed: "",
          partial: null,
          reasoning: null,
          raw: null,
          stderr: null,
          outcome: "pending",
          chars: null,
          error: null,
          durationMs: null,
        });
        started.set(att, event.t);
        break;
      }
      case "call.delta":
        if (attempt) {
          const piece = text(data.text) ?? "";
          const thought = text(data.reasoning) ?? "";
          // A piece that only carries thought is not a chunk of the reply.
          if (piece !== "" || thought === "") {
            attempt.deltas.push(piece);
            attempt.streamed += piece;
          }
          if (thought !== "") attempt.reasoning = (attempt.reasoning ?? "") + thought;
        }
        break;
      case "call.raw":
        if (attempt) attempt.raw = (attempt.raw ?? "") + (text(data.text) ?? "");
        break;
      case "call.stderr":
        if (attempt) attempt.stderr = (attempt.stderr ?? "") + (text(data.text) ?? "");
        break;
      case "call.completed":
      case "call.failed":
        if (attempt && event.att !== null) {
          attempt.outcome = event.type === "call.completed" ? "completed" : "failed";
          attempt.chars = typeof data.chars === "number" ? data.chars : null;
          if (typeof data.reasoning === "string" && data.reasoning !== "") attempt.reasoning = data.reasoning;
          if (event.type === "call.failed") {
            const partial = text(data.partialText);
            if (partial !== null && partial !== "") attempt.partial = partial;
            const thought = text(data.partialReasoning);
            if (thought !== null && thought !== "" && attempt.reasoning === null) attempt.reasoning = thought;
          }
          attempt.error = event.type === "call.failed" ? text(data.message) : null;
          attempt.durationMs = latencyOf(event) ?? clockMs(started.get(event.att), event.t);
        }
        break;
      case "call.retry":
        retries += 1;
        break;
      case "parse.succeeded":
        parse.push({ seq: event.seq, att: event.att, kind: "succeeded", issues: [], reason: null });
        break;
      case "parse.failed":
        parse.push({ seq: event.seq, att: event.att, kind: "failed", issues: strings(data.issues), reason: null });
        break;
      case "parse.repair":
        parse.push({ seq: event.seq, att: event.att, kind: "repair", issues: [], reason: text(data.reason) });
        break;
      case "answer.submitted":
        output.text = text(data.text);
        break;
      case "revision.submitted":
        output.text = text(data.text);
        output.decisions = list<CritiqueDecision>(data.decisions);
        output.diffRatio = typeof data.diffRatio === "number" ? data.diffRatio : null;
        break;
      case "critique.submitted":
        output.votes = list<ScoreVote>(data.votes);
        output.voterLabel = text(data.voterLabel);
        break;
      case "referee.summary.completed":
        output.text = text(data.text);
        output.summary = { state: "completed", detail: output.text ?? "" };
        break;
      case "referee.summary.failed":
        output.summary = { state: "failed", detail: text(data.reason) ?? "" };
        break;
      default:
        break;
    }
  }

  const ordered = [...attempts.values()].sort((a, b) => a.att - b.att);
  let scores: CallScoresView | null = null;
  if (head.round !== null && head.phase !== "referee" && head.phase !== "answer") {
    // A revision answers the critiques of the round before it.
    const scoreRound = head.phase === "revise" ? head.round - 1 : head.round;
    const computed = events.find((event) => event.type === "scores.computed" && event.data.round === scoreRound);
    if (computed) {
      const table = list<RankedSeat>(computed.data.table);
      scores = {
        round: scoreRound,
        table,
        w: typeof computed.data.w === "number" ? computed.data.w : null,
        own: head.seat === null ? null : (table.find((row) => row.seat === head.seat) ?? null),
      };
    }
  }

  const durations = ordered.flatMap((item) => (item.durationMs === null ? [] : [item.durationMs]));
  const last = ordered.at(-1);
  return {
    call,
    phase: head.phase,
    round: head.round,
    seat: head.seat,
    attempts: ordered,
    parse,
    repair: buildRepair(ordered, parse),
    output,
    scores,
    metrics: {
      attempts: ordered.length,
      retries,
      repairs: parse.filter((step) => step.kind === "repair").length,
      durationMs: durations.length === 0 ? null : durations.reduce((sum, value) => sum + value, 0),
      chars: last?.chars ?? null,
      deltaChunks: ordered.reduce((sum, item) => sum + item.deltas.length, 0),
      eventCount: own.length,
    },
    seqs: own.map((event) => event.seq),
  };
}
