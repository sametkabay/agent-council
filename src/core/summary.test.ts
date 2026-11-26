import { describe, expect, it } from "vitest";
import { shortenWithGates, summaryPrompt, summaryRepairPrompt } from "./summary.ts";
import type { ModelClient, ModelRequest } from "./types.ts";
import { monthsIn, summaryFaithful } from "./why.ts";

const SOURCE =
  "The launch moved to 12 March after 3 reviews. Costs rose by 15 percent, so the team cut scope and kept the date. ".repeat(4) +
  "Ocak ayında 7 kişi katıldı.";

function scripted(replies: Array<string | Error>): { model: ModelClient; requests: ModelRequest[] } {
  const requests: ModelRequest[] = [];
  return {
    requests,
    model: {
      async complete(request) {
        requests.push(request);
        const next = replies[requests.length - 1];
        if (next instanceof Error) throw next;
        return { text: next ?? "" };
      },
    },
  };
}

const input = (model: ModelClient) => ({
  model,
  profileId: "referee",
  question: "What happened?",
  sourceText: SOURCE,
  round: 2,
});

describe("fidelity gates", () => {
  it("accepts a short subset and rejects each way of breaking it", () => {
    expect(summaryFaithful(SOURCE, "Launch moved to 12 March; costs rose 15 percent.")).toEqual({ ok: true });
    expect(summaryFaithful(SOURCE, "")).toEqual({ ok: false, reason: "empty" });
    expect(summaryFaithful(SOURCE, "x".repeat(SOURCE.length))).toEqual({ ok: false, reason: "too_long" });
    expect(summaryFaithful(SOURCE, "It cost 16 percent more.")).toEqual({
      ok: false,
      reason: "number_not_in_source",
    });
  });

  it("the 40% limit is exact", () => {
    const original = "a".repeat(100);
    expect(summaryFaithful(original, "b".repeat(40))).toEqual({ ok: true });
    expect(summaryFaithful(original, "b".repeat(41))).toEqual({ ok: false, reason: "too_long" });
  });

  it("dates in words must come from the source too", () => {
    expect(summaryFaithful(SOURCE, "Moved to 12 March.")).toEqual({ ok: true });
    expect(summaryFaithful(SOURCE, "Moved to 12 April.")).toEqual({ ok: false, reason: "date_not_in_source" });
    expect(summaryFaithful(SOURCE, "Ocak ayında 7 kişi.")).toEqual({ ok: true });
    expect(summaryFaithful(SOURCE, "Şubat ayında.")).toEqual({ ok: false, reason: "date_not_in_source" });
  });

  it("monthsIn: ambiguous words only count capitalised, May never counts", () => {
    expect(monthsIn("In January and DECEMBER, mayıs, Mayıs")).toEqual(["january", "december", "mayıs", "mayıs"]);
    expect(monthsIn("We march on. May I? Mart'ta, mart ayı")).toEqual(["mart"]);
    expect(monthsIn("It was in March.")).toEqual(["march"]);
    expect(monthsIn("marching Aprilfool")).toEqual([]);
  });
});

describe("shortenWithGates (summaries the user opens)", () => {
  it("one call is enough when the first summary passes", async () => {
    const run = scripted(["Launch moved to 12 March."]);
    const outcome = await shortenWithGates(input(run.model));
    expect(outcome).toEqual({ ok: true, text: "Launch moved to 12 March.", repaired: false, calls: 1 });
    expect(run.requests).toHaveLength(1);
    expect(run.requests[0]).toMatchObject({
      phase: "referee",
      seat: "hakem",
      hakemProfileId: "referee",
      repair: false,
      sourceText: SOURCE,
    });
    expect(run.requests[0]!.prompt).toBe(summaryPrompt("What happened?", SOURCE));
  });

  it("the input is the question and the full text, nothing else", () => {
    const prompt = summaryPrompt("What happened?", SOURCE);
    expect(prompt).toContain("Question: What happened?");
    expect(prompt.endsWith(SOURCE)).toBe(true);
  });

  it("a failed gate gets exactly one repair, which names the gate", async () => {
    const run = scripted(["It cost 99 percent more.", "Costs rose 15 percent."]);
    const outcome = await shortenWithGates(input(run.model));
    expect(outcome).toEqual({ ok: true, text: "Costs rose 15 percent.", repaired: true, calls: 2 });
    expect(run.requests[1]).toMatchObject({ repair: true, repairReason: "number_not_in_source" });
    expect(run.requests[1]!.prompt).toBe(summaryRepairPrompt("What happened?", SOURCE, "number_not_in_source"));
    expect(run.requests[1]!.prompt).toContain("number that is not in the answer");
  });

  it("two failed gates give up: no third call, the reason is the last gate", async () => {
    const run = scripted(["", "x".repeat(SOURCE.length)]);
    const outcome = await shortenWithGates(input(run.model));
    expect(outcome).toEqual({ ok: false, reason: "too_long", calls: 2 });
    expect(run.requests).toHaveLength(2);
  });

  it("a call that throws is a value, never an exception, and is not retried", async () => {
    const run = scripted([new Error("HTTP 500")]);
    const outcome = await shortenWithGates(input(run.model));
    expect(outcome).toEqual({ ok: false, reason: "call_failed", message: "HTTP 500", calls: 1 });
    const text = scripted(["Costs rose 15 percent.", "unused"]);
    const second = await shortenWithGates({
      ...input({
        async complete(request) {
          if (request.repair) throw "plain";
          return { text: "invented 77" };
        },
      }),
    });
    expect(second).toMatchObject({ ok: false, reason: "call_failed", message: "plain", calls: 2 });
    expect(text.requests).toHaveLength(0);
  });

  it("every repair hint is wired", () => {
    for (const reason of ["empty", "too_long", "number_not_in_source", "date_not_in_source"] as const) {
      expect(summaryRepairPrompt("Q", "A", reason)).toContain("Try again.");
    }
  });
});
