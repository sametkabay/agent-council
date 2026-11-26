import { describe, expect, it } from "vitest";
import type { ModelRequest } from "@/core/types";
import { buildPrompt, extractJsonArray, parseReply } from "./format.ts";

const base: ModelRequest = { phase: "answer", round: 1, seat: 0, question: "Q?", prompt: "P" };

describe("prompts", () => {
  it("adds the format each phase needs and keeps the engine prompt intact", () => {
    expect(buildPrompt(base).user).toBe("P\n\nWrite your answer in Markdown.");
    expect(buildPrompt({ ...base, phase: "critique" }).user).toContain('"targetLabel"');
    expect(buildPrompt({ ...base, phase: "revise" }).user).toContain("DECISIONS");
    expect(buildPrompt(base).system).toContain("council");
  });

  it("the referee prompt is passed through and the system forbids new facts", () => {
    const prompt = buildPrompt({ ...base, phase: "referee", seat: "hakem", prompt: "shorten this" });
    expect(prompt.user).toBe("shorten this");
    expect(prompt.system).toContain("never add facts, numbers or dates");
  });
});

describe("extractJsonArray", () => {
  it("finds a fenced or bare array and rejects the rest", () => {
    expect(extractJsonArray('```json\n[{"a":1}]\n```')?.items).toEqual([{ a: 1 }]);
    expect(extractJsonArray("no array")).toBeNull();
    expect(extractJsonArray("[not json]")).toBeNull();
    expect(extractJsonArray('{"a":[1]}x]')).toBeNull();
    expect(extractJsonArray("] before [")).toBeNull();
  });
});

describe("parseReply", () => {
  const critique: ModelRequest = { ...base, phase: "critique" };

  it("critique: structured scores from a fenced array; junk rows are skipped", () => {
    const raw = 'Here:\n```json\n[{"targetLabel":"B","score":7,"issue":"thin"},{"targetLabel":"C","score":"x"},{"targetLabel":"D","score":5}]\n```';
    expect(parseReply(critique, raw).scores).toEqual([
      { targetLabel: "B", score: 7, issue: "thin" },
      { targetLabel: "D", score: 5, issue: "" },
    ]);
  });

  it("critique: no array leaves scores unset so the engine records a parse failure", () => {
    const reply = parseReply(critique, "I refuse");
    expect(reply.scores).toBeUndefined();
    expect(reply.text).toBe("I refuse");
  });

  const revise: ModelRequest = { ...base, phase: "revise" };

  it("revise: decisions before ANSWER, the answer after", () => {
    const raw = 'DECISIONS\n[{"targetLabel":"B","verdict":"partial","reason":"half"},{"targetLabel":"C","verdict":"maybe","reason":"x"},{"targetLabel":"D","verdict":"accept"}]\nANSWER\n# New\nbody';
    const reply = parseReply(revise, raw);
    expect(reply.text).toBe("# New\nbody");
    expect(reply.decisions).toEqual([{ targetLabel: "B", verdict: "partial", reason: "half" }]);
  });

  it("revise: a marker with no decision array is all answer", () => {
    expect(parseReply(revise, "DECISIONS\nnone\nANSWER:\nthe text")).toEqual({ text: "the text" });
  });

  it("revise: no marker but an array still yields decisions, and the array leaves the answer", () => {
    const raw = 'DECISIONS\n```json\n[{"targetLabel":"B","verdict":"reject","reason":"no"}]\n```\nThe revised answer.';
    const reply = parseReply(revise, raw);
    expect(reply.decisions).toHaveLength(1);
    expect(reply.text).toBe("The revised answer.");
    expect(reply.text).not.toContain("targetLabel");
  });

  it("revise: plain prose is all answer with no decisions", () => {
    expect(parseReply(revise, "  just text ")).toEqual({ text: "just text" });
  });

  it("answer and referee replies are trimmed text", () => {
    expect(parseReply(base, "  a  ")).toEqual({ text: "a" });
    expect(parseReply({ ...base, phase: "referee", seat: "hakem" }, "\ns\n")).toEqual({ text: "s" });
  });
});
