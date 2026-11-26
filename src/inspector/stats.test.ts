import { describe, expect, it } from "vitest";
import { makeEvent, sampleEvents } from "@/testing/sampleEvents";
import { callExtras, sessionStats } from "./stats";

describe("session stats", () => {
  it("sums phases, retries and latencies over the sample", () => {
    const stats = sessionStats(sampleEvents());
    expect(stats.phases.map((row) => row.phase)).toEqual(["answer", "critique", "revise", "referee"]);
    const critique = stats.phases.find((row) => row.phase === "critique")!;
    expect(critique.calls).toBe(6);
    expect(critique.retries).toBe(1);
    expect(stats.slowestMs).toBeGreaterThanOrEqual(stats.medianMs ?? 0);
    expect(stats.durations.length).toBeGreaterThan(5);
  });

  it("reports nothing as null, never as zero", () => {
    const stats = sessionStats([]);
    expect(stats.medianMs).toBeNull();
    expect(stats.slowestMs).toBeNull();
    expect(stats.phases).toEqual([]);
  });

  it("reads optional provider facts and leaves absent ones null", () => {
    const base = { call: "answer.1.0", phase: "answer" as const, round: 1, seat: 0, att: 1 };
    const events = [
      makeEvent(1, "call.started", { ...base, data: { prompt: "p", adapter: "openai", model: "m1" } }),
      makeEvent(2, "call.completed", { ...base, data: { chars: 5, ttftMs: 420, finish: "stop", exitCode: 0, usage: { input: 12, output: 3 } } }),
    ];
    expect(callExtras(events, "answer.1.0")).toEqual({
      adapter: "openai",
      model: "m1",
      ttftMs: 420,
      finish: "stop",
      exitCode: 0,
      usage: { input: 12, output: 3, total: 15 },
    });
    expect(callExtras(sampleEvents(), "answer.1.0")).toEqual({ adapter: null, model: null, ttftMs: null, usage: null, finish: null, exitCode: null });
    const totals = sessionStats([events[0]!, makeEvent(2, "call.completed", { ...base, data: { usage: { total: 40 } } })]);
    expect(totals.phases[0]?.tokens).toBe(40);
  });
});
