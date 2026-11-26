export type SummaryRejection = "empty" | "too_long" | "number_not_in_source" | "date_not_in_source";

export type SummaryGate = { ok: true } | { ok: false; reason: SummaryRejection };

export function numbersIn(text: string): string[] {
  return text.match(/\d+(?:[.,]\d+)?/g) ?? [];
}

const MONTHS =
  /(?<![\p{L}])(?:january|february|april|june|july|august|september|october|november|december|ocak|şubat|nisan|mayıs|haziran|temmuz|ağustos|eylül|ekim|kasım|aralık)(?![\p{L}])/giu;
/** "March" and "Mart" double as a verb or a word, so they only count in their capitalised form. */
const AMBIGUOUS_MONTHS = /(?<![\p{L}])(?:March|Mart)(?![\p{L}])/gu;

/** Month names (English and Turkish). Dates in words must come from the source too. */
export function monthsIn(text: string): string[] {
  const found = [...(text.match(MONTHS) ?? []), ...(text.match(AMBIGUOUS_MONTHS) ?? [])];
  return found.map((name) => name.toLocaleLowerCase("en"));
}

/** Referee summaries must be a short subset: not empty, no new numbers or dates, at most 40% as long. */
export function summaryFaithful(original: string, summary: string): SummaryGate {
  if (summary.trim() === "") return { ok: false, reason: "empty" };
  if (summary.length > Math.floor(original.length * 0.4)) {
    return { ok: false, reason: "too_long" };
  }
  const allowed = new Set(numbersIn(original));
  for (const value of numbersIn(summary)) {
    if (!allowed.has(value)) return { ok: false, reason: "number_not_in_source" };
  }
  const months = new Set(monthsIn(original));
  for (const name of monthsIn(summary)) {
    if (!months.has(name)) return { ok: false, reason: "date_not_in_source" };
  }
  return { ok: true };
}

export function whyWinner(seat: number, medianScore: number, locale: "en" | "tr"): string {
  const who = `Seat ${seat + 1}`;
  const score = Number.isInteger(medianScore) ? String(medianScore) : medianScore.toFixed(1);
  if (locale === "tr") return `${who} medyan ${score} ile önde.`;
  return `${who} leads with median ${score}.`;
}
