import type { Locale, MessageKey } from "@/i18n";
import { glyphChar } from "./glyphChars";
import { statusText } from "@/stage/status";
import type { Note, SeatState } from "./stage";

export type Translate = (key: MessageKey, vars?: Record<string, string | number>) => string;

export function numberFormat(locale: Locale): Intl.NumberFormat {
  return new Intl.NumberFormat(locale === "tr" ? "tr-TR" : "en-US", { maximumFractionDigits: 1 });
}

export function seatName(names: readonly string[], seat: number, t: Translate): string {
  const given = names[seat]?.trim();
  return given ? given : t("seat", { n: seat + 1 });
}

/** The seat chip's word (ui-ux-v3 §3.4). The card's kind ("Cevap", "Eleştiri") is shown on the card, not here. */
export function seatStateText(seat: SeatState, t: Translate): string {
  if (seat.failed) return statusText("failed", t);
  if (seat.retry !== null && seat.status === "writing") return t("hallState_retry", { n: seat.retry });
  switch (seat.status) {
    case "idle":
      return statusText("waiting", t);
    case "writing":
      return statusText("writing", t);
    case "reading":
      return statusText("reading", t);
    case "failed":
      return statusText("failed", t);
    default:
      // A finished critique has read the others; until its revision starts it still reads as "Okuyor" (B11).
      if (seat.kind === "critique" && seat.read) return statusText("reading", t);
      return statusText("done", t);
  }
}

/** The reading progress behind a "Okuyor" chip, for its tooltip: "2/2 okudu". Empty when there is none. */
export function seatReadDetail(seat: SeatState, t: Translate): string {
  if (!seat.read || seat.read.m === 0) return "";
  if (seat.status !== "reading" && !(seat.kind === "critique" && seat.status === "done")) return "";
  return t("status_readProgress", { k: seat.read.k, m: seat.read.m });
}

export function noteText(note: Note, names: readonly string[], locale: Locale, t: Translate): string {
  const name = note.seat === undefined ? "" : `${glyphChar(note.seat)} ${seatName(names, note.seat, t)}`;
  const median = note.median === undefined ? "" : numberFormat(locale).format(note.median);
  return t(`hallNote_${note.kind}` as MessageKey, { round: note.round ?? 1, name, median });
}

