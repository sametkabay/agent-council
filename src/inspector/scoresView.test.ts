import { describe, expect, it } from "vitest";
import { sampleEvents } from "@/testing/sampleEvents";
import { agreementLevel, buildScoreMatrix, revealedAuthors, tallyDecisions } from "./scoresView";

describe("score matrix", () => {
  const events = sampleEvents();
  const beforeScores = events.filter((event) => event.seq < 35);

  it("keeps the authors behind their labels until the round is scored", () => {
    const hidden = buildScoreMatrix(beforeScores, 1)!;
    expect(hidden.revealed).toBe(false);
    expect(hidden.labels).toEqual(["A", "B", "C"]);
    expect(hidden.rank).toEqual([]);
    expect(hidden.median.every((item) => item.value === null)).toBe(true);
    expect(revealedAuthors(beforeScores, 1)).toBeNull();
    // Stepping back hides them again: the same call with fewer events.
    expect(buildScoreMatrix(events, 1)?.revealed).toBe(true);
    expect(revealedAuthors(events, 1)).toEqual({ A: 2, B: 0, C: 1 });
  });

  it("builds judge rows with the diagonal marked and totals once scored", () => {
    const matrix = buildScoreMatrix(events, 1)!;
    expect(matrix.rows.map((row) => row.voterLabel)).toEqual(["A", "B", "C"]);
    const b = matrix.rows.find((row) => row.voterLabel === "B")!;
    expect(b.cells.find((cell) => cell.label === "B")).toMatchObject({ self: true, score: null });
    expect(b.cells.find((cell) => cell.label === "C")).toMatchObject({ self: false, score: 10 });
    expect(matrix.median.find((item) => item.label === "C")?.value).toBe(9);
    expect(matrix.rank).toEqual(["C", "B", "A"]);
    expect(matrix.w).toBeCloseTo(0.111, 2);
  });

  it("has no matrix for a round that never opened scoring", () => {
    expect(buildScoreMatrix(events, 9)).toBeNull();
    expect(buildScoreMatrix([], 1)).toBeNull();
  });

  it("names the level of agreement and tallies verdicts", () => {
    expect(agreementLevel(0.9)).toBe("high");
    expect(agreementLevel(0.5)).toBe("medium");
    expect(agreementLevel(0.1)).toBe("low");
    expect(
      tallyDecisions([
        { targetLabel: "A", verdict: "accept", reason: "" },
        { targetLabel: "B", verdict: "reject", reason: "" },
        { targetLabel: "C", verdict: "accept", reason: "" },
      ]),
    ).toEqual({ accept: 2, partial: 0, reject: 1 });
  });
});
