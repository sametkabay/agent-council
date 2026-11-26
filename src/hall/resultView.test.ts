import { describe, expect, it } from "vitest";
import { createMockModel } from "@/core/mockModel";
import { runCouncil } from "@/core/engine";
import { buildResultView } from "./resultView.ts";

describe("buildResultView", () => {
  it("orders winner first and uses the session's own threshold", async () => {
    const result = await runCouncil(
      { question: "Q?", seed: 4, hakemProfileId: null, summarizeOverChars: 10 },
      createMockModel(4),
    );
    const view = buildResultView(result.events);
    expect(view.winner?.seat).toBe(result.winnerSeat);
    expect(view.threshold).toBe(10);
    expect([view.winner, ...view.others].map((a) => a?.rank)).toEqual([1, 2, 3]);
    expect(view.winner?.text).toBe(result.winnerText);
    expect(view.question).toBe("Q?");
    expect(view.winner?.long).toBe(true);
  });

  it("falls back to the documented threshold and survives an empty log", () => {
    const view = buildResultView([]);
    expect(view.threshold).toBe(2400);
    expect(view.winner).toBeNull();
    expect(view.why).toBeNull();
    expect(view.others).toEqual([]);
  });
});
