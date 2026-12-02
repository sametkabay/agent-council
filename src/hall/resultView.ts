import { replaySession, type ReplayState } from "@/core/replay";
import { LIMITS } from "@/core/types";
import type { CouncilEvent, EventPhase } from "@/core/types";
import { diffWords } from "@/inspector/wordDiff";
import { agreementLevel, type Agreement } from "@/inspector/scoresView";
import { seatStats, type SeatStat } from "@/inspector/stats";
import { readerFromEvents, type ReaderNote } from "@/stage/readerView";
import { classifyFailure, type FailureReason } from "./failureReason";
import { answerProgress, wasStopped, type AnswerProgress } from "./stopped";

export interface AnswerView {
  seat: number;
  /** 1 = winner. */
  rank: number;
  text: string;
  median: number;
  borda: number;
  /** Longer than the referee threshold. Only these can be shortened. */
  long: boolean;
}

/**
 * Why the winner won, in the terms of the ranking and nothing more (ui-ux-v3 §4.5, B9). The kind says
 * which of the three rules told it; the screen turns it into plain words.
 */
export type WhyView =
  /** The score is ahead of every other answer. */
  | { kind: "top"; median: number }
  /** The score ties with the runner-up, and the judges' rankings (Borda) separate them. */
  | { kind: "ranked"; median: number; rank: number }
  /** Score and ranking both tie: the order of the seats decided. */
  | { kind: "tie"; median: number };

/** What the winner's answer went through between the draft and the final text; `null` when it was never revised. */
export interface ChangesView {
  added: number;
  removed: number;
  /** Notes the winner accepted outright. */
  accepted: number;
  draft: string;
  revised: string;
  notes: ReaderNote[];
}

/** The model call that took a failed session down. */
export interface FailedCallView {
  call: string;
  seat: number;
  phase: EventPhase | null;
  round: number | null;
  /** The call's own failure message, as the engine logged it. */
  message: string;
}

/** How a seat stands in a session that did not finish. */
export interface SeatOutcome {
  seat: number;
  state: "done" | "failed" | "open";
}

/** How far the judges agreed on the final round (Kendall's W). */
export interface ConsensusView {
  w: number;
  level: Agreement;
  /** Scores the winner got. */
  votes: number;
}

/** A seat's row in the statistics table: what it wrote and cost, with its score. */
export interface SeatStatView extends SeatStat {
  rank: number | null;
  median: number | null;
  borda: number | null;
}

export interface ResultView {
  status: ReplayState["status"];
  failure: ReplayState["failure"];
  /** The seat whose model call gave up last, when the session failed on a call. `null` when no call is to blame. */
  failedSeat: number | null;
  /** The call behind `failedSeat`. */
  failedCall: FailedCallView | null;
  /** The failure told in a word: from the failed call's message, else from the session's. `null` when it did not fail. */
  reason: FailureReason | null;
  /** Every seat of a session that did not finish: answered, failed, or not reached. Empty otherwise. */
  seats: SeatOutcome[];
  /** Every scored answer in rank order (the winner first). */
  ranked: AnswerView[];
  /** How many agents and rounds the session had, and how long it ran (`null` when the log has no time). */
  agents: number;
  rounds: number;
  durationMs: number | null;
  changes: ChangesView | null;
  question: string;
  threshold: number;
  winner: AnswerView | null;
  others: AnswerView[];
  summary: ReplayState["summary"];
  why: WhyView | null;
  /** The judges' agreement on the last scored round; `null` when the log has no `w`. */
  consensus: ConsensusView | null;
  /** Per-seat statistics of a finished session; empty otherwise. */
  seatStats: SeatStatView[];
  /** The user stopped the session (it is stored as failed; ui-ux-v3 §10.1). */
  stopped: boolean;
  /** Answers finished, of the seats the session had. */
  progress: AnswerProgress;
  /** An unfinished session's answers (stopped or failed): the latest text of each seat that wrote one, in seat order. Not scored. */
  completed: Array<{ seat: number; text: string }>;
}

/** The latest answer or revision of every seat that submitted one. */
function completedAnswers(events: readonly CouncilEvent[]): Array<{ seat: number; text: string }> {
  const latest = new Map<number, string>();
  for (const event of events) {
    if ((event.type === "answer.submitted" || event.type === "revision.submitted") && typeof event.seat === "number" && typeof event.data.text === "string") {
      latest.set(event.seat, event.data.text);
    }
  }
  return [...latest].sort(([a], [b]) => a - b).map(([seat, text]) => ({ seat, text }));
}

function thresholdOf(events: readonly CouncilEvent[]): number {
  const created = events.find((event) => event.type === "session.created");
  const config = (created?.data.config ?? {}) as { summarizeOverChars?: unknown };
  return typeof config.summarizeOverChars === "number" ? config.summarizeOverChars : LIMITS.summarizeOverChars;
}

/**
 * The call that took the session down. The engine rethrows the lowest seat's failure of a phase, and
 * `session.failed` names that call ("<call> failed: ..."), so that call wins: its last attempt, the one
 * that gave up. Without a match, the lowest seat among the unrecovered failures of the last failing phase.
 * A call that failed and then succeeded on a retry is not to blame. Referee and non-call failures give null.
 * The result screen and the replay's opening both read the call from here, so they always name the same one.
 */
export function failedCallEvent(events: readonly CouncilEvent[]): CouncilEvent | null {
  const failures = unrecoveredFailures(events);
  if (failures.length === 0) return null;
  const message = [...events].reverse().find((event) => event.type === "session.failed")?.data.message;
  if (typeof message === "string") {
    const named = [...failures].reverse().find((event) => message.startsWith(`${event.call} failed:`));
    if (named) return named;
  }
  const last = failures[failures.length - 1] as CouncilEvent;
  const group = failures.filter((event) => event.round === last.round && event.phase === last.phase);
  const lowest = Math.min(...group.map((event) => event.seat as number));
  return group.find((event) => event.seat === lowest) ?? last;
}

/** The seat whose model call took the session down (see `failedCallEvent`). */
export function failedSeatOf(events: readonly CouncilEvent[]): number | null {
  const event = failedCallEvent(events);
  return event === null ? null : (event.seat as number);
}

/**
 * The failed attempts of calls that never succeeded afterwards. A call that failed and then completed on a
 * retry is recovered; one that completed before it failed is not, since nothing came after the failure.
 */
function unrecoveredFailures(events: readonly CouncilEvent[]): CouncilEvent[] {
  const lastDone = new Map<string, number>();
  events.forEach((event, index) => {
    if (event.type === "call.completed" && event.call) lastDone.set(event.call, index);
  });
  return events.filter((event, index) => {
    if (event.type !== "call.failed" || typeof event.seat !== "number" || !event.call) return false;
    return (lastDone.get(event.call) ?? -1) < index;
  });
}

/** Every seat with a call that failed and never succeeded on a retry. */
function unrecoveredSeats(events: readonly CouncilEvent[]): Set<number> {
  return new Set(unrecoveredFailures(events).map((event) => event.seat as number));
}

/** Why the winner won: the median, then the judges' ranking, then the seat order. */
function whyOf(winner: AnswerView, others: readonly AnswerView[]): WhyView {
  const runnerUp = others[0];
  if (!runnerUp || winner.median > runnerUp.median) return { kind: "top", median: winner.median };
  if (winner.borda > runnerUp.borda) return { kind: "ranked", median: winner.median, rank: runnerUp.rank };
  return { kind: "tie", median: winner.median };
}

function wordsIn(ops: ReturnType<typeof diffWords>, kind: "add" | "del"): number {
  return ops.filter((op) => op.kind === kind).reduce((sum, op) => sum + op.text.split(/\s+/).filter(Boolean).length, 0);
}

/** "+42 / −18 words, 2 notes accepted" for the winner; `null` when the winner never revised its answer. */
function changesOf(events: readonly CouncilEvent[], seat: number): ChangesView | null {
  const data = readerFromEvents(events, seat);
  if (data.draft === null || data.revised === null) return null;
  const ops = diffWords(data.draft, data.revised);
  return {
    added: wordsIn(ops, "add"),
    removed: wordsIn(ops, "del"),
    accepted: data.notes.filter((note) => note.verdict === "accept").length,
    draft: data.draft,
    revised: data.revised,
    notes: data.notes,
  };
}

function sessionConfig(events: readonly CouncilEvent[]): { agentCount?: unknown; rounds?: unknown } {
  const created = events.find((event) => event.type === "session.created");
  return (created?.data.config ?? {}) as { agentCount?: unknown; rounds?: unknown };
}

function outcomes(events: readonly CouncilEvent[], total: number, failed: ReadonlySet<number>): SeatOutcome[] {
  const answered = new Set<number>();
  for (const event of events) if (event.type === "answer.submitted" && typeof event.seat === "number") answered.add(event.seat);
  return Array.from({ length: total }, (_, seat) => ({
    seat,
    state: failed.has(seat) ? "failed" : answered.has(seat) ? "done" : "open",
  }));
}

function consensusOf(state: ReplayState, winnerSeat: number | null): ConsensusView | null {
  const round = [...state.rounds].reverse().find((item) => item.w !== null);
  if (!round || round.w === null) return null;
  const votes = round.table.find((row) => row.seat === winnerSeat)?.votes ?? 0;
  return { w: round.w, level: agreementLevel(round.w), votes };
}

/** The result screen's data, built from `core` events alone (live and from history alike). */
export function buildResultView(events: readonly CouncilEvent[]): ResultView {
  const state = replaySession(events);
  const threshold = thresholdOf(events);
  const lastRound = state.rounds.at(-1);
  const textOf = new Map((lastRound?.texts ?? []).map((item) => [item.seat, item.text]));
  const answers: AnswerView[] = state.ranking.map((row, index) => {
    const text = textOf.get(row.seat) ?? "";
    return {
      seat: row.seat,
      rank: index + 1,
      text,
      median: row.median,
      borda: row.borda,
      long: text.length > threshold,
    };
  });
  const winner = state.winnerSeat === null ? null : (answers.find((a) => a.seat === state.winnerSeat) ?? null);
  const stopped = state.status === "failed" && wasStopped(events);
  const failedNow = state.status === "failed" && !stopped;
  const callEvent = failedNow ? failedCallEvent(events) : null;
  const failedCall: FailedCallView | null =
    callEvent === null
      ? null
      : {
          call: callEvent.call ?? "",
          seat: callEvent.seat as number,
          phase: callEvent.phase,
          round: callEvent.round,
          message: typeof callEvent.data.message === "string" ? callEvent.data.message : "",
        };
  const config = sessionConfig(events);
  const agents = typeof config.agentCount === "number" ? config.agentCount : state.agentCount;
  const last = events.at(-1);
  const others = answers.filter((answer) => answer !== winner);
  return {
    status: state.status,
    failure: state.failure,
    // A stop is nobody's fault: no seat is to blame and there is no model to test.
    failedSeat: failedCall?.seat ?? null,
    failedCall,
    reason: failedNow ? classifyFailure(failedCall?.message || state.failure?.message || "") : null,
    seats: state.status === "failed" ? outcomes(events, agents, failedNow ? unrecoveredSeats(events) : new Set()) : [],
    ranked: answers,
    agents,
    rounds: typeof config.rounds === "number" ? config.rounds : state.rounds.length,
    durationMs: last && Number.isFinite(last.t) && last.t > 0 ? last.t : null,
    changes: winner ? changesOf(events, winner.seat) : null,
    question: state.question,
    threshold,
    winner,
    others,
    summary: state.summary,
    why: winner ? whyOf(winner, others) : null,
    consensus: winner ? consensusOf(state, winner.seat) : null,
    seatStats:
      state.status === "completed"
        ? seatStats(events).map((stat) => {
            const answer = answers.find((item) => item.seat === stat.seat);
            return { ...stat, rank: answer?.rank ?? null, median: answer?.median ?? null, borda: answer?.borda ?? null };
          })
        : [],
    stopped,
    progress: answerProgress(events),
    completed: state.status === "failed" ? completedAnswers(events) : [],
  };
}
