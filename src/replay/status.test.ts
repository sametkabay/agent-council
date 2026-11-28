import { describe, expect, it } from "vitest";
import { sampleEvents } from "@/testing/sampleEvents";
import type { LiveStream } from "./controller";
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

  describe("live calls", () => {
    const running = (call: string, over: Partial<LiveStream> = {}): LiveStream => ({
      call,
      seat: 0,
      phase: "answer",
      round: 1,
      att: 1,
      text: "",
      reasoning: "",
      done: false,
      ...over,
    });
    // Answer phase has just started: the three answer calls are running but not in the log yet.
    const opened = events.filter((event) => event.seq <= 3);

    it("counts running calls that the log does not have yet", () => {
      const streams = [running("answer.1.0"), running("answer.1.1"), running("answer.1.2")];
      expect(stripInfo(opened, events, true, streams)).toMatchObject({ phase: "answer", calls: 3, running: 3, totalCalls: null });
    });

    it("keeps a finished live call in the count but not among the running ones", () => {
      const streams = [running("answer.1.0", { done: true }), running("answer.1.1"), running("answer.1.2")];
      expect(stripInfo(opened, events, true, streams)).toMatchObject({ calls: 3, running: 2 });
    });

    it("counts finished and running live calls together, and only the running ones as running", () => {
      // Two seats are done, one still writes: the phase has not ended, so none of them is in the log.
      const streams = [running("answer.1.0", { done: true }), running("answer.1.1", { done: true }), running("answer.1.2")];
      expect(stripInfo(opened, events, true, streams)).toMatchObject({ phase: "answer", calls: 3, running: 1, totalCalls: null });
    });

    it("counts a call once, from the log or from its stream", () => {
      const streams = [running("answer.1.0", { done: true }), running("answer.1.1", { done: true }), running("answer.1.2", { done: true })];
      // Logged calls are counted from the log; their streams add nothing, even while still listed.
      expect(stripInfo(events.slice(0, 16), events, true, streams)).toMatchObject({ calls: 3, running: 0 });
      expect(stripInfo(events.filter((event) => event.seq <= 5), events, true, [running("answer.1.0", { done: true })])).toMatchObject({
        calls: 1,
        running: 0,
      });
    });

    it("keeps the count when the phase ends and its calls reach the log", () => {
      const streams = [running("answer.1.0"), running("answer.1.1"), running("answer.1.2")];
      const before = stripInfo(opened, events, true, streams);
      const after = stripInfo(events.slice(0, 16), events, true, []);
      expect(before.calls).toBe(3);
      expect(after.calls).toBe(3);
      expect(after.running).toBe(0);
    });

    it("ignores streams for a finished log, so a replay reads as before", () => {
      const streams = [running("critique.9.9")];
      expect(stripInfo(events.slice(0, 20), events, false, streams)).toEqual(stripInfo(events.slice(0, 20), events, false));
      expect(stripInfo(events.slice(0, 20), events, false)).toMatchObject({ calls: 4, running: 0, totalCalls: 15 });
    });
  });

  it("shows the last table until the final ranking arrives", () => {
    expect(standing(events.slice(0, 30))).toEqual([]);
    const afterRound1 = standing(events.filter((event) => event.seq <= 35));
    expect(afterRound1.map((row) => row.seat)).toEqual([1, 0, 2]);
    expect(standing(events).map((row) => row.seat)).toEqual([2, 1, 0]);
  });
});
