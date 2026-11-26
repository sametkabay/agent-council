export type SummaryRejection = "empty" | "too_long" | "number_not_in_source";

export type SummaryGate = { ok: true } | { ok: false; reason: SummaryRejection };

export function numbersIn(text: string): string[] {
  return text.match(/\d+(?:[.,]\d+)?/g) ?? [];
}

/** Referee summaries must be a short subset: not empty, no new numbers, at most 40% as long. */
export function summaryFaithful(original: string, summary: string): SummaryGate {
  if (summary.trim() === "") return { ok: false, reason: "empty" };
  if (summary.length > Math.floor(original.length * 0.4)) {
    return { ok: false, reason: "too_long" };
  }
  const allowed = new Set(numbersIn(original));
  for (const value of numbersIn(summary)) {
    if (!allowed.has(value)) return { ok: false, reason: "number_not_in_source" };
  }
  return { ok: true };
}

export function whyWinner(seat: number, medianScore: number, locale: "en" | "tr"): string {
  const who = `Seat ${seat + 1}`;
  const score = Number.isInteger(medianScore) ? String(medianScore) : medianScore.toFixed(1);
  if (locale === "tr") return `${who} medyan ${score} ile önde.`;
  return `${who} leads with median ${score}.`;
}
