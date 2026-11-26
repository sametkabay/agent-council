import type { SummaryRejection } from "./why.ts";
import { summaryFaithful } from "./why.ts";
import type { ModelClient } from "./types.ts";

/** Prompt for the one referee call: the question and the full winning text, nothing else. */
export function summaryPrompt(question: string, sourceText: string): string {
  return [
    "Shorten the answer below for a reader who wants the gist.",
    "Write plain text, at most 40% as long as the answer.",
    "Use only facts, numbers and dates that already appear in the answer. Do not add anything new.",
    "",
    `Question: ${question}`,
    "",
    "Answer:",
    sourceText,
  ].join("\n");
}

const REJECTION_HINT: Record<SummaryRejection, string> = {
  empty: "The summary was empty.",
  too_long: "The summary was longer than 40% of the answer.",
  number_not_in_source: "The summary used a number that is not in the answer.",
  date_not_in_source: "The summary used a date that is not in the answer.",
};

/** Prompt for the single repair call. It names the gate that failed. */
export function summaryRepairPrompt(
  question: string,
  sourceText: string,
  reason: SummaryRejection,
): string {
  return `${REJECTION_HINT[reason]} Try again.\n\n${summaryPrompt(question, sourceText)}`;
}

export type ShortenOutcome =
  | { ok: true; text: string; repaired: boolean; calls: number }
  | { ok: false; reason: SummaryRejection | "call_failed"; message?: string; calls: number };

export interface ShortenInput {
  model: ModelClient;
  profileId: string;
  question: string;
  sourceText: string;
  round: number;
}

/**
 * One shortening call, the fidelity gates, at most one repair. It never throws: a failure is a
 * value, and the caller keeps the full text. Used for the answers a user opens on demand.
 */
export async function shortenWithGates(input: ShortenInput): Promise<ShortenOutcome> {
  const { model, profileId, question, sourceText, round } = input;
  let calls = 0;
  let reason: SummaryRejection | null = null;
  for (const repair of [false, true]) {
    if (repair && reason === null) break;
    calls += 1;
    try {
      const response = await model.complete({
        phase: "referee",
        round,
        seat: "hakem",
        question,
        prompt: repair
          ? summaryRepairPrompt(question, sourceText, reason as SummaryRejection)
          : summaryPrompt(question, sourceText),
        sourceText,
        hakemProfileId: profileId,
        repair,
        ...(repair && reason !== null ? { repairReason: reason } : {}),
      });
      const text = response.text.trim();
      const gate = summaryFaithful(sourceText, text);
      if (gate.ok) return { ok: true, text, repaired: repair, calls };
      reason = gate.reason;
    } catch (error) {
      return {
        ok: false,
        reason: "call_failed",
        message: error instanceof Error ? error.message : String(error),
        calls,
      };
    }
  }
  return { ok: false, reason: reason as SummaryRejection, calls };
}
