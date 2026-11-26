import { describe, expect, it } from "vitest";
import { createMockModel } from "./mockModel.ts";
import { summaryFaithful } from "./why.ts";

describe("mock model summary", () => {
  it("cuts at a word boundary and stays a faithful short summary", async () => {
    const sourceText = "Answer birch in round 2, seed 4. Why is the sky blue during the day and red at dusk?";
    const model = createMockModel(4);
    const { text } = await model.complete({
      phase: "referee",
      round: 2,
      seat: "hakem",
      question: "q",
      prompt: "p",
      sourceText,
    });
    const body = text.replace(/^Summary: /, "");
    expect(sourceText.startsWith(body)).toBe(true);
    expect(/\s/.test(sourceText.charAt(body.length)) || body.length === sourceText.length).toBe(true);
    expect(summaryFaithful(sourceText, body)).toEqual({ ok: true });
  });
});
