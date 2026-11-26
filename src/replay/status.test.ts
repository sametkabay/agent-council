import { describe, expect, it } from "vitest";
import { sampleEvents } from "@/testing/sampleEvents";
import { standing, stripInfo } from "./status";

describe("status strip and standing", () => {
  const events = sampleEvents();

  it("follows round, phase and call count to the cursor", () => {
    expect(stripInfo([], events, false)).toMatchObject({ round: 1, rounds: 2, phase: "idle", calls: 0, totalCalls: 15 });
    const mid = events.filter((event) => event.seq <= 20);
    expect(stripInfo(mid, events, false)).toMatchObject({ round: 1, phase: "critique", calls: 4 });
    expect(stripInfo(events, events, false)).toMatchObject({ round: 2, phase: "done", stopped: null });
  });

  it("does not know the total of a log that is still open", () => {
    expect(stripInfo(events.slice(0, 10), events, true).totalCalls).toBeNull();
  });

  it("reports why a session stopped", () => {
    const failed = { ...events[1]!, seq: 99, type: "session.failed" as const, data: { code: "quota", message: "out of quota" } };
    expect(stripInfo([...events.slice(0, 5), failed], events, false)).toMatchObject({ phase: "failed", stopped: "out of quota" });
  });

  it("shows the last table until the final ranking arrives", () => {
    expect(standing(events.slice(0, 30))).toEqual([]);
    const afterRound1 = standing(events.filter((event) => event.seq <= 35));
    expect(afterRound1.map((row) => row.seat)).toEqual([1, 0, 2]);
    expect(standing(events).map((row) => row.seat)).toEqual([2, 1, 0]);
  });
});
