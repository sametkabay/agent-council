import type { Locale, MessageKey } from "@/i18n";
import { glyphChar } from "./glyphChars";
import { FAILURE_WORD, type FailureKind } from "./failureReason";
import { formatMeasured, seatStatusKey } from "@/stage/liveView";
import { statusText, thinkingSeconds } from "@/stage/status";
import type { Note, SeatState } from "./stage";

export type Translate = (key: MessageKey, vars?: Record<string, string | number>) => string;

export function numberFormat(locale: Locale): Intl.NumberFormat {
  return new Intl.NumberFormat(locale === "tr" ? "tr-TR" : "en-US", { maximumFractionDigits: 1 });
}

export function seatName(names: readonly string[], seat: number, t: Translate): string {
  const given = names[seat]?.trim();
  return given ? given : t("seat", { n: seat + 1 });
}

/**
 * The seat chip's word (ui-ux-v3 §3.4). The card's kind ("Cevap", "Eleştiri") is shown on the card, not
 * here. A finished call says how long it took, measured: "Bitti · 7,0 sn", or just "Bitti" when the log
 * has no time (never "0", never a dash: the dash belongs to the duration columns). `waitedMs` is how long a call has waited for its first token.
 */
export function seatStateText(seat: SeatState, t: Translate, locale: Locale, waitedMs = 0, stopped = false): string {
  const key = seatStatusKey(seat, waitedMs, stopped);
  if (key === "thinking" || key === "writing") {
    if (seat.retry !== null) return t("hallState_retry", { n: seat.retry });
  }
  if (key === "failed" && seat.failure) return failureLabel(seat.failure, t);
  if (key === "done") {
    const measured = formatMeasured(seat.ms, locale);
    return measured === null ? t("status_doneNoTime") : t("status_doneIn", { s: measured });
  }
  if (key === "thinkingLong") return statusText(key, t, { s: thinkingSeconds(waitedMs) });
  return statusText(key, t);
}

/**
 * The few words a failure is named with (ui-ux-v4 §4.1): "provider returned 503", "model not found". `null` when
 * the message names no cause (an error with no HTTP status that is not one of the known kinds): nothing is invented.
 */
export function failureReasonText(failure: { kind: FailureKind; status: number | null }, t: Translate): string | null {
  if (failure.kind === "other" || failure.kind === "provider_error") {
    return failure.status === null ? null : t("stage_reason_status", { status: failure.status });
  }
  return t(FAILURE_WORD[failure.kind]);
}

/** A failed seat's chip: "Error · model not found", or plain "Error" when no cause is named. */
export function failureLabel(failure: { kind: FailureKind; status: number | null }, t: Translate): string {
  const reason = failureReasonText(failure, t);
  return reason === null ? t("status_failed") : t("hallState_failed", { reason });
}

/** The reading progress behind a "Okuyor" chip, for its tooltip: "2/2 okudu". Empty when there is none. */
export function seatReadDetail(seat: SeatState, t: Translate): string {
  if (!seat.read || seat.read.m === 0 || seat.status !== "reading") return "";
  return t("status_readProgress", { k: seat.read.k, m: seat.read.m });
}

export function noteText(note: Note, names: readonly string[], locale: Locale, t: Translate): string {
  const name = note.seat === undefined ? "" : `${glyphChar(note.seat)} ${seatName(names, note.seat, t)}`;
  const median = note.median === undefined ? "" : numberFormat(locale).format(note.median);
  if (note.kind === "seatError") {
    const reason = failureReasonText(note.failure ?? { kind: "other", status: null }, t);
    return reason === null ? t("hallNote_seatErrorPlain", { name }) : t("hallNote_seatError", { name, reason });
  }
  return t(`hallNote_${note.kind}` as MessageKey, { round: note.round ?? 1, name, median });
}

