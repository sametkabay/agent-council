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
