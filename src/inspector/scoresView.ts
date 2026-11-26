import type { RankedSeat } from "@/core/rank";
import type { CouncilEvent, CritiqueDecision, ScoreVote } from "@/core/types";

export type Agreement = "high" | "medium" | "low";

/** Kendall's W: from 0.66 up the judges mostly agree, under 0.33 they barely do. */
export function agreementLevel(w: number): Agreement {
  if (w >= 0.66) return "high";
  if (w >= 0.33) return "medium";
  return "low";
}

export interface MatrixRow {
  /** Label of the judge's own answer (`B`). */
  voterLabel: string;
  voterSeat: number;
  /** Score per answer label; `null` for the judge's own answer or a missing vote. */
  cells: Array<{ label: string; score: number | null; self: boolean }>;
}

export interface ScoreMatrix {
  round: number;
  labels: string[];
  /** The label of each seat. Known to the log, but shown only once `revealed`. */
  seatOf: Record<string, number>;
  /** `scores.computed` for the round has been applied: the authors may be named. */
  revealed: boolean;
  rows: MatrixRow[];
  median: Array<{ label: string; value: number | null }>;
  borda: Array<{ label: string; value: number | null }>;
  /** Labels from best to worst; empty before the scores are computed. */
  rank: string[];
  w: number | null;
}

/**
 * The judge × answer matrix of one round, from the events seen so far. Authors stay behind their
 * `A B C` labels until `scores.computed` of that round has been applied; stepping back hides them.
 */
export function buildScoreMatrix(events: readonly CouncilEvent[], round: number): ScoreMatrix | null {
  const opened = events.find((event) => event.type === "phase.started" && event.phase === "critique" && event.round === round);
  const rawLabels = opened && Array.isArray(opened.data.labels) ? (opened.data.labels as Array<{ seat: number; label: string }>) : [];
  if (rawLabels.length === 0) return null;
  const seatOf: Record<string, number> = {};
  for (const item of rawLabels) seatOf[item.label] = item.seat;
  const labels = Object.keys(seatOf).sort();

  const rows: MatrixRow[] = [];
  for (const event of events) {
    if (event.type !== "critique.submitted" || event.round !== round || typeof event.seat !== "number") continue;
    const voterLabel = typeof event.data.voterLabel === "string" ? event.data.voterLabel : "";
    const votes = Array.isArray(event.data.votes) ? (event.data.votes as ScoreVote[]) : [];
    rows.push({
      voterLabel,
      voterSeat: event.seat,
      cells: labels.map((label) => {
        const vote = votes.find((item) => (item as { targetLabel?: string }).targetLabel === label);
        return { label, score: vote ? vote.score : null, self: label === voterLabel };
      }),
    });
  }
  rows.sort((a, b) => a.voterLabel.localeCompare(b.voterLabel));

  const computed = events.find((event) => event.type === "scores.computed" && event.data.round === round);
  const table = computed && Array.isArray(computed.data.table) ? (computed.data.table as RankedSeat[]) : [];
  const labelOfSeat = new Map(rawLabels.map((item) => [item.seat, item.label]));
  const byLabel = (pick: (row: RankedSeat) => number) =>
    labels.map((label) => {
      const row = table.find((item) => labelOfSeat.get(item.seat) === label);
      return { label, value: row ? pick(row) : null };
    });
  return {
    round,
    labels,
    seatOf,
    revealed: computed !== undefined,
    rows,
    median: byLabel((row) => row.median),
    borda: byLabel((row) => row.borda),
    rank: table.flatMap((row) => {
      const label = labelOfSeat.get(row.seat);
      return label === undefined ? [] : [label];
    }),
    w: computed && typeof computed.data.w === "number" ? computed.data.w : null,
  };
}

export interface DecisionTally {
  accept: number;
  partial: number;
  reject: number;
}

export function tallyDecisions(decisions: readonly CritiqueDecision[]): DecisionTally {
  const tally = { accept: 0, partial: 0, reject: 0 };
  for (const decision of decisions) tally[decision.verdict] += 1;
  return tally;
}

/** Label → seat for a round, `null` while the authors are hidden. */
export function revealedAuthors(events: readonly CouncilEvent[], round: number): Record<string, number> | null {
  const matrix = buildScoreMatrix(events, round);
  return matrix && matrix.revealed ? matrix.seatOf : null;
}
