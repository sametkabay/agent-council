import { intlTag, translate, type Locale } from "@/i18n";
import type { SeatState, StageState } from "@/hall/stage";
import { isStoppedMessage } from "@/hall/stopped";
import { THINK_LONG_MS } from "@/ui/motion";
import type { StatusKey } from "./status";

/**
 * What the live stage says, worked out from `StageState` and nothing else (ui-ux-v3 §3.4, §4.3).
 * Kept apart from the components so each rule has a test: the chip's word, the card's kind, the
 * table's phase, the card's height in lines.
 */

/** A first token has come: reasoning, an answer or anything streamed for the call in flight. */
export function hasTokens(seat: SeatState): boolean {
  return seat.typed !== null || seat.thought !== "" || seat.stream.raw !== "";
}

/**
 * The seat's word in the status vocabulary. `waitedMs` is how long the call has been waiting for a
 * first token; past `THINK_LONG_MS` it turns "Still thinking". A seat is "writing" once answer text
 * is streaming into its card, and "thinking" before that, even when the model streams its reasoning.
 */
export function seatStatusKey(seat: SeatState, waitedMs = 0, stopped = false): StatusKey {
  if (seat.failed || seat.status === "failed") return stopped ? "stopped" : "failed";
  switch (seat.status) {
    case "idle":
      return "waiting";
    case "reading":
      return "reading";
    case "writing":
      if (seat.stream.raw !== "") return "writing";
      return waitedMs >= THINK_LONG_MS && !hasTokens(seat) ? "thinkingLong" : "thinking";
    default:
      return "done";
  }
}

/** The session ended because the user stopped it (not because a model call gave up). */
export function stageStopped(state: StageState): boolean {
  return (state.status === "failed" || state.phase === "failed") && isStoppedMessage(state.failure);
}

/**
 * A measured time with its unit: "6 ms" under a second, "7.0 s" / "7,0 sn" from there (one decimal, the
 * language's own separator). A time that rounds to nothing is "<1 ms", never "0" (AGENTS.md: no 0 ms).
 * `null` when no time was measured (a missing or zero value).
 */
export function formatMeasured(ms: number | null, locale: Locale): string | null {
  if (ms === null || !Number.isFinite(ms) || ms <= 0) return null;
  const whole = Math.round(ms);
  if (whole < 1000) return whole < 1 ? "<1 ms" : `${whole} ms`;
  const seconds = new Intl.NumberFormat(intlTag(locale), { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(ms / 1000);
  return `${seconds} ${translate(locale, "unitSeconds")}`;
}

export type CardKindKey = { key: "answer" | "revising" | "revised"; round: number };

/**
 * What the card holds: the first answer ("Cevap · Tur 1"), a revision being written ("Revizyon · Tur 2"),
 * or a finished one ("Taslak → Revize"). A critique is not a card: its seat still holds its paper.
 */
export function cardKind(seat: SeatState, state: StageState): CardKindKey {
  if (state.phase === "revise" && seat.status === "writing") return { key: "revising", round: state.round };
  if (seat.version > 1) return { key: "revised", round: state.round };
  return { key: "answer", round: 1 };
}

export type TablePhase = "ready" | "starting" | "thinking" | "writing" | "reading" | "noting" | "revising" | "scoring" | "summarizing" | "result" | "failed" | "stopped";

/**
 * The word in the middle of the table. In an answer: "Thinking" until a first answer token is on a
 * card, then "Writing". In a critique: "Reading" until a seat is leaving its notes.
 */
export function tablePhase(state: StageState, live: boolean): TablePhase {
  if (state.status === "failed" || state.phase === "failed") return stageStopped(state) ? "stopped" : "failed";
  if (state.status === "completed" || state.phase === "done") return "result";
  switch (state.phase) {
    case "idle":
      return state.status === "idle" && !live ? "ready" : "starting";
    case "answer":
      return state.seats.some((seat) => seat.stream.raw !== "" || seat.status === "done") ? "writing" : "thinking";
    case "revise":
      return "revising";
    case "critique":
      return state.seats.some((seat) => seat.stream.raw !== "" || seat.status === "done") ? "noting" : "reading";
    case "score":
      return "scoring";
    case "referee":
      return "summarizing";
    default:
      return "starting";
  }
}

export interface CardLayoutInput {
  count: number;
  /** The inspector is open beside the stage: narrower cards. */
  compact: boolean;
  /** The phone list. */
  stack: boolean;
  /** The composer's quiet preview: one line, no card chrome. */
  preview: boolean;
}

/**
 * The body's fixed height in lines (§3.3). It never changes while the session runs, so the cards
 * never grow: 7 lines for up to four seats, 5 for five and six, one fewer for four seats or fewer
 * beside the inspector, 6 on a phone. The preview is one line.
 */
export function cardLines({ count, compact, stack, preview }: CardLayoutInput): number {
  if (preview) return 1;
  if (stack) return 6;
  if (count >= 5) return 5;
  return compact ? 6 : 7;
}

/**
 * How many seats have finished their part of the phase. A failed seat is not one of them: it did not finish,
 * it stopped (ui-ux-v4 §4.1). It is counted apart, by `failedSeats`.
 */
export function finishedSeats(state: StageState): number {
  return state.seats.filter((seat) => seat.status === "done" && !seat.failed).length;
}

/** How many seats have failed and not recovered (a retry clears it). Nothing is counted once the session was stopped by the user. */
export function failedSeats(state: StageState): number {
  if (stageStopped(state)) return 0;
  return state.seats.filter((seat) => seat.failed).length;
}
