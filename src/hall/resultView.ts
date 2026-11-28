import { replaySession, type ReplayState } from "@/core/replay";
import { LIMITS } from "@/core/types";
import type { CouncilEvent } from "@/core/types";
import { whyWinner } from "@/core/why";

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
  return {
    status: state.status,
    failure: state.failure,
    failedSeat: state.status === "failed" ? failedSeatOf(events) : null,
    question: state.question,
    threshold,
    winner,
    others: answers.filter((answer) => answer !== winner),
    summary: state.summary,
    why: winner
      ? { en: whyWinner(winner.seat, winner.median, "en"), tr: whyWinner(winner.seat, winner.median, "tr") }
      : null,
  };
}
