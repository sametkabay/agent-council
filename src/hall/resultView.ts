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
 * The seat whose model call gave up last: the one that took the session down. A call that failed and
 * then succeeded on a retry is not to blame. Referee and non-call failures give null.
 */
export function failedSeatOf(events: readonly CouncilEvent[]): number | null {
  const recovered = new Set<string>();
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index];
    if (!event?.call) continue;
    if (event.type === "call.completed") recovered.add(event.call);
    else if (event.type === "call.failed" && typeof event.seat === "number" && !recovered.has(event.call)) return event.seat;
  }
  return null;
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
