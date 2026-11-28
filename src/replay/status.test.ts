import { describe, expect, it } from "vitest";
import type { CouncilEvent } from "@/core/types";
import { listCalls } from "@/inspector/callView";
import { makeEvent, sampleEvents } from "@/testing/sampleEvents";
import type { LiveStream } from "./controller";
import { standing, stripInfo } from "./status";

describe("status strip and standing", () => {
  const events = sampleEvents();

  it("follows round, phase and call count to the cursor", () => {
    expect(stripInfo([], events, false)).toMatchObject({ round: 1, rounds: 2, phase: "idle", calls: 0, totalCalls: 13 });
    const mid = events.filter((event) => event.seq <= 20);
    expect(stripInfo(mid, events, false)).toMatchObject({ round: 1, phase: "critique", calls: 4 });
    // Seq 21 is the second attempt of critique.1.0: the cursor moves, the call count does not.
    expect(stripInfo(events.filter((event) => event.seq <= 21), events, false)).toMatchObject({ calls: 4, totalCalls: 13 });
    expect(stripInfo(events, events, false)).toMatchObject({ round: 2, phase: "done", stopped: null });
  });

  describe("retried calls", () => {
    // The mock session already retries two calls (critique.1.0 and revise.2.1): 15 starts, 13 calls.
    // `retried()` adds one more attempt to the first call on top of that.
    const firstStart = events.find((event) => event.type === "call.started")!;
    const retried = (): CouncilEvent[] => {
      const at = events.indexOf(firstStart);
      const retry = { ...firstStart, seq: firstStart.seq + 0.5, att: (firstStart.att ?? 1) + 1 };
      return [...events.slice(0, at + 1), retry, ...events.slice(at + 1)];
    };

    it("counts a call once however many attempts it had", () => {
      const log = retried();
      expect(log.filter((event) => event.type === "call.started")).toHaveLength(16);
      expect(stripInfo(log, log, false)).toMatchObject({ calls: 13, totalCalls: 13 });
      expect(stripInfo([firstStart, { ...firstStart, seq: 99, att: 2 }], events, false).calls).toBe(1);
    });

    it("shows the same number as the inspector's call list for a finished log", () => {
      const log = retried();
      expect(stripInfo(log, log, false).totalCalls).toBe(listCalls(log).length);
      expect(listCalls(log).some((call) => call.attempts === 2)).toBe(true);
    });

    it("counts a call without an id once per event, as before", () => {
      const anonymous = [makeEvent(1, "call.started"), makeEvent(2, "call.started")];
      expect(stripInfo(anonymous, anonymous, false)).toMatchObject({ calls: 2, totalCalls: 2 });
    });

    it("does not count a live retry twice, from the log or from its stream", () => {
      const log = retried();
      const upTo = log.filter((event) => event.seq <= 5);
      const stream: LiveStream = { call: firstStart.call!, seat: 0, phase: "answer", round: 1, att: 2, text: "", reasoning: "", done: false };
      const before = stripInfo(upTo, log, true).calls;
      // The retry's stream shares the logged call id, so it adds nothing to the count.
      expect(stripInfo(upTo, log, true, [stream])).toMatchObject({ calls: before, running: 0 });
      // A retry of a call the log does not have yet is still one running call.
      expect(stripInfo([], log, true, [stream])).toMatchObject({ calls: 1, running: 1 });
    });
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
      expect(stripInfo(events.slice(0, 20), events, false)).toMatchObject({ calls: 4, running: 0, totalCalls: 13 });
    });
  });

  it("shows the last table until the final ranking arrives", () => {
    expect(standing(events.slice(0, 30))).toEqual([]);
    const afterRound1 = standing(events.filter((event) => event.seq <= 35));
    expect(afterRound1.map((row) => row.seat)).toEqual([1, 0, 2]);
    expect(standing(events).map((row) => row.seat)).toEqual([2, 1, 0]);
  });
});
