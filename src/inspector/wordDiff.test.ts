import { describe, expect, it } from "vitest";
import { diffRatio } from "@/core/diff";
import { diffWords } from "./wordDiff";

describe("word diff", () => {
  it("marks added and removed words and merges runs", () => {
    expect(diffWords("the cat sat down", "the dog sat down now")).toEqual([
      { kind: "same", text: "the" },
      { kind: "del", text: "cat" },
      { kind: "add", text: "dog" },
      { kind: "same", text: "sat down" },
      { kind: "add", text: "now" },
    ]);
  });

  it("is empty-safe and identical-safe", () => {
    expect(diffWords("", "")).toEqual([]);
    expect(diffWords("same text", "same   text")).toEqual([{ kind: "same", text: "same text" }]);
    expect(diffWords("", "new words")).toEqual([{ kind: "add", text: "new words" }]);
    expect(diffWords("old words", "")).toEqual([{ kind: "del", text: "old words" }]);
  });

  it("keeps the same word split as the ratio used elsewhere", () => {
    const before = "one two three four five six";
    const after = "one two 3 four five seven eight";
    const ops = diffWords(before, after);
    const kept = ops.filter((op) => op.kind === "same").flatMap((op) => op.text.split(" ")).length;
    const total = before.split(" ").length + after.split(" ").length;
    expect(Math.round((1 - (2 * kept) / total) * 10_000) / 10_000).toBe(diffRatio(before, after));
  });

  it("falls back to replace-all when the table would be huge", () => {
    const a = Array.from({ length: 2500 }, (_, i) => `a${i}`).join(" ");
    const b = Array.from({ length: 2500 }, (_, i) => `b${i}`).join(" ");
    const ops = diffWords(a, b);
    expect(ops.map((op) => op.kind)).toEqual(["del", "add"]);
  });
});
