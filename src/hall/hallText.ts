import type { Locale, MessageKey } from "@/i18n";
import { glyphChar } from "./glyphChars";
import type { Note, SeatState } from "./stage";

export type Translate = (key: MessageKey, vars?: Record<string, string | number>) => string;

export function numberFormat(locale: Locale): Intl.NumberFormat {
  return new Intl.NumberFormat(locale === "tr" ? "tr-TR" : "en-US", { maximumFractionDigits: 1 });
}

export function seatName(names: readonly string[], seat: number, t: Translate): string {
  const given = names[seat]?.trim();
  return given ? given : t("seat", { n: seat + 1 });
}

export function seatStateText(seat: SeatState, t: Translate): string {
  if (seat.failed) return t("hallState_failed");
  if (seat.retry !== null && seat.status === "writing") return t("hallState_retry", { n: seat.retry });
  const kind = t(`hallKind_${seat.kind}` as MessageKey);
  switch (seat.status) {
    case "idle":
      return t("hallState_idle");
    case "writing":
      return `${kind} · ${t("hallState_writing")}`;
    case "reading":
      return t("hallState_reading", { k: seat.read?.k ?? 0, m: seat.read?.m ?? 0 });
    case "failed":
      return t("hallState_failed");
    default:
      if (seat.kind === "critique" && seat.read) return t("hallState_read", { m: seat.read.m });
      return `${kind} · ${t("hallState_done")}`;
  }
}

export function noteText(note: Note, names: readonly string[], locale: Locale, t: Translate): string {
  const name = note.seat === undefined ? "" : `${glyphChar(note.seat)} ${seatName(names, note.seat, t)}`;
  const median = note.median === undefined ? "" : numberFormat(locale).format(note.median);
  return t(`hallNote_${note.kind}` as MessageKey, { round: note.round ?? 1, name, median });
}

