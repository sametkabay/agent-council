import { describe, expect, it } from "vitest";
import { parseComposer } from "./composer.ts";

const good = { version: 1, agentCount: 3, rounds: 2, seatModelIds: ["m-abc1", null, "m-abc2"], referee: "unset" };

describe("the composer record", () => {
  it("accepts what the composer writes, for every referee state", () => {
    expect(parseComposer(good)).toEqual(good);
    expect(parseComposer({ ...good, referee: "none" })?.referee).toBe("none");
    expect(parseComposer({ ...good, referee: "m-ref9" })?.referee).toBe("m-ref9");
    expect(parseComposer({ ...good, seatModelIds: [] })?.seatModelIds).toEqual([]);
  });

  it("keeps the 2–6 and 2–4 limits", () => {
    for (const agentCount of [1, 7, 2.5]) expect(parseComposer({ ...good, agentCount })).toBeNull();
    for (const rounds of [1, 5, 3.2]) expect(parseComposer({ ...good, rounds })).toBeNull();
    expect(parseComposer({ ...good, agentCount: 6, rounds: 4 })).not.toBeNull();
  });

  it("refuses anything that is not a model id, a seventh seat, an extra field or another version", () => {
    expect(parseComposer({ ...good, seatModelIds: ["gpt-4o"] })).toBeNull();
    expect(parseComposer({ ...good, referee: "gpt-4o" })).toBeNull();
    expect(parseComposer({ ...good, seatModelIds: Array(7).fill(null) })).toBeNull();
    expect(parseComposer({ ...good, question: "What now?" })).toBeNull();
    expect(parseComposer({ ...good, version: 2 })).toBeNull();
  });

  it("a record with a key-looking value is not a record: nothing but ids fit", () => {
    expect(parseComposer({ ...good, seatModelIds: ["sk-test-0000"] })).toBeNull();
    expect(parseComposer({ ...good, referee: "sk-test-0000" })).toBeNull();
  });

  it("anything else is null", () => {
    for (const raw of [null, undefined, 3, "x", [], {}]) expect(parseComposer(raw)).toBeNull();
  });
});
