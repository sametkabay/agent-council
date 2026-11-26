import { describe, expect, it } from "vitest";
import { countRedacted, markText } from "./marked";

describe("marked text", () => {
  it("cuts at [REDACTED] and keeps the text", () => {
    const parts = markText("key [REDACTED] and [REDACTED] end");
    expect(parts.map((part) => part.kind)).toEqual(["plain", "redacted", "plain", "redacted", "plain"]);
    expect(parts.map((part) => part.text).join("")).toBe("key [REDACTED] and [REDACTED] end");
    expect(countRedacted("a [REDACTED] b [REDACTED]")).toBe(2);
    expect(countRedacted("clean")).toBe(0);
  });

  it("marks search hits case-insensitively and escapes the query", () => {
    const parts = markText("Hello hello (a+b) [REDACTED] HELLO", "hello");
    expect(parts.filter((part) => part.kind === "hit").map((part) => part.text)).toEqual(["Hello", "hello", "HELLO"]);
    expect(markText("a (b) c", "(b)").some((part) => part.kind === "hit")).toBe(true);
    expect(markText("no marks here", "  ").every((part) => part.kind === "plain")).toBe(true);
  });

  it("does not search inside the redaction mark", () => {
    expect(markText("[REDACTED]", "redacted").map((part) => part.kind)).toEqual(["redacted"]);
  });
});
