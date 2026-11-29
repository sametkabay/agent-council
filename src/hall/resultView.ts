import { replaySession, type ReplayState } from "@/core/replay";
import { LIMITS } from "@/core/types";
import type { CouncilEvent } from "@/core/types";
import { whyWinner } from "@/core/why";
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

export interface ResultView {
  status: ReplayState["status"];
  failure: ReplayState["failure"];
  /** The seat whose model call gave up last, when the session failed on a call. `null` when no call is to blame. */
  failedSeat: number | null;
  question: string;
  threshold: number;
  winner: AnswerView | null;
  others: AnswerView[];
  summary: ReplayState["summary"];
  why: { en: string; tr: string } | null;
  /** The user stopped the session (it is stored as failed; ui-ux-v3 §10.1). */
  stopped: boolean;
  /** Answers finished, of the seats the session had. */
  progress: AnswerProgress;
  /** A stopped session's answers: the latest text of each seat that wrote one, in seat order. Not scored. */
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
 * The seat whose model call took the session down. The engine rethrows the lowest seat's failure of a
 * phase, and `session.failed` names that call ("<call> failed: ..."), so that call wins. Without a
 * match, the lowest seat among the unrecovered failures of the last failing phase. A call that failed
 * and then succeeded on a retry is not to blame. Referee and non-call failures give null.
 */
export function failedSeatOf(events: readonly CouncilEvent[]): number | null {
  const completed = new Set<string>();
  for (const event of events) if (event.type === "call.completed" && event.call) completed.add(event.call);
  const failures = events.filter(
    (event) => event.type === "call.failed" && typeof event.seat === "number" && event.call && !completed.has(event.call),
  );
  if (failures.length === 0) return null;
  const message = [...events].reverse().find((event) => event.type === "session.failed")?.data.message;
  if (typeof message === "string") {
    const named = failures.find((event) => message.startsWith(`${event.call} failed:`));
    if (named) return named.seat as number;
  }
  const last = failures[failures.length - 1] as CouncilEvent;
  const group = failures.filter((event) => event.round === last.round && event.phase === last.phase);
  return Math.min(...group.map((event) => event.seat as number));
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
  return {
    status: state.status,
    failure: state.failure,
    // A stop is nobody's fault: no seat is to blame and there is no model to test.
    failedSeat: state.status === "failed" && !stopped ? failedSeatOf(events) : null,
    question: state.question,
    threshold,
    winner,
    others: answers.filter((answer) => answer !== winner),
    summary: state.summary,
    why: winner
      ? { en: whyWinner(winner.seat, winner.median, "en"), tr: whyWinner(winner.seat, winner.median, "tr") }
      : null,
    stopped,
    progress: answerProgress(events),
    completed: stopped ? completedAnswers(events) : [],
  };
}
