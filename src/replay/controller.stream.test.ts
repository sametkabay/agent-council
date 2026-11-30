import { describe, expect, it } from "vitest";
import type { CouncilEvent, LiveEvent } from "@/core/types";
import { makeEvent } from "@/testing/sampleEvents";
import { ReplayController, type StageControl } from "./controller";

function setup() {
  const pushed: LiveEvent[] = [];
  const restored: number[] = [];
  const stage: StageControl = {
    push: (event) => void pushed.push(event as LiveEvent),
    flush: () => undefined,
    restore: () => void restored.push(pushed.length),
    busy: () => false,
    setFloor: () => undefined,
  };
  const controller = new ReplayController({ stage, count: 2, rounds: 2, schedule: () => () => undefined });
  controller.startLive();
  return { controller, pushed };
}

const base = { seat: 0, phase: "answer", round: 1, call: "answer.1.0", att: 1 } as const;
const live = (type: "call.started" | "call.delta" | "call.completed" | "call.failed", data: Record<string, unknown> = {}): LiveEvent => {
  const { seq: _seq, parent: _parent, ...event } = makeEvent(0, type, { ...base, data });
  return event;
};
const logged = (seq: number, type: "call.started" | "call.delta" | "call.completed", data: Record<string, unknown> = {}): CouncilEvent => makeEvent(seq, type, { ...base, data });

describe("live streams in the controller", () => {
  it("tracks the call that is running: reply and thought grow apart, completion marks it done", () => {
    const { controller } = setup();
    controller.pushProgress(live("call.started"));
    controller.pushProgress(live("call.delta", { reasoning: "think " }));
    controller.pushProgress(live("call.delta", { text: "Hel" }));
    controller.pushProgress(live("call.delta", { text: "lo", reasoning: "more" }));
    expect(controller.getSnapshot().streams).toEqual([
      { call: "answer.1.0", seat: 0, phase: "answer", round: 1, att: 1, text: "Hello", reasoning: "think more", done: false, startT: 0, ms: null },
    ]);
    controller.pushProgress(live("call.completed", { chars: 5 }));
    expect(controller.getSnapshot().streams[0]!.done).toBe(true);
  });

  it("a call that ended but is not in the log yet keeps its measured time (AGE-196: 'Done 12.9 s', never 'Done —')", () => {
    const { controller } = setup();
    controller.pushProgress({ ...live("call.started"), t: 1_000 });
    controller.pushProgress({ ...live("call.completed", { latencyMs: 12_900 }), t: 13_950 });
    expect(controller.getSnapshot().streams[0]).toMatchObject({ done: true, ms: 12_900 });
  });

  it("without a measured latency the time is the clock from the start of the call, and no time is never zero", () => {
    const { controller } = setup();
    controller.pushProgress({ ...live("call.started"), t: 1_000 });
    controller.pushProgress({ ...live("call.failed", { message: "x" }), t: 3_500 });
    expect(controller.getSnapshot().streams[0]).toMatchObject({ done: true, ms: 2_500 });
    controller.pushProgress({ ...live("call.started"), call: "answer.1.1", t: 4_000 });
    controller.pushProgress({ ...live("call.completed"), call: "answer.1.1", t: 4_000 });
    expect(controller.getSnapshot().streams[1]).toMatchObject({ done: true, ms: null });
  });

  it("a retry starts the call's stream again", () => {
    const { controller } = setup();
    controller.pushProgress(live("call.started"));
    controller.pushProgress(live("call.delta", { text: "lost" }));
    controller.pushProgress(live("call.failed", { message: "x" }));
    controller.pushProgress({ ...live("call.started"), att: 2 });
    expect(controller.getSnapshot().streams).toEqual([
      { call: "answer.1.0", seat: 0, phase: "answer", round: 1, att: 2, text: "", reasoning: "", done: false, startT: 0, ms: null },
    ]);
  });

  it("drops a stream once the log has the call, and keeps unrelated events out of the list", () => {
    const { controller } = setup();
    controller.pushProgress(live("call.started"));
    controller.pushProgress(live("call.delta", { text: "x" }));
    controller.pushProgress(live("call.completed"));
    controller.pushLive(logged(1, "call.started"));
    controller.pushLive(logged(2, "call.delta", { text: "x" }));
    expect(controller.getSnapshot().streams).toHaveLength(1);
    controller.pushLive(logged(3, "call.completed"));
    expect(controller.getSnapshot().streams).toEqual([]);
    // Events with no call, and a delta for a call that never started, change nothing.
    const before = controller.getSnapshot();
    controller.pushProgress({ ...live("call.delta", { text: "z" }), call: null });
    controller.pushProgress({ ...live("call.delta", { text: "z" }), call: "other" });
    controller.pushProgress({ ...live("call.completed"), call: "other" });
    expect(controller.getSnapshot().streams).toEqual(before.streams);
  });

  it("hands every delta to the hall at once, whether or not the log shows trace", () => {
    const { controller, pushed } = setup();
    controller.pushProgress(live("call.started"));
    controller.pushProgress(live("call.delta", { text: "a" }));
    expect(pushed.map((event) => event.type)).toEqual(["call.started", "call.delta"]);
    controller.setIncludeTrace(true);
    controller.pushProgress(live("call.delta", { text: "b" }));
    expect(pushed.at(-1)!.data.text).toBe("b");
  });

  it("does not play a delta twice when the log catches up, and the log keeps it as trace", () => {
    const { controller, pushed } = setup();
    controller.pushProgress(live("call.started"));
    controller.pushProgress(live("call.delta", { text: "a" }));
    const count = pushed.length;
    controller.pushLive(logged(1, "call.started"));
    controller.pushLive(logged(2, "call.delta", { text: "a" }));
    expect(pushed).toHaveLength(count);
    const snapshot = controller.getSnapshot();
    expect(snapshot.all.map((event) => event.type)).toEqual(["call.started", "call.delta"]);
    // Trace is not a step: the cursor and the counts see the core events only.
    expect(snapshot.total).toBe(1);
  });

  it("shows the stream again after the cursor went back and returned to the live end", () => {
    const { controller, pushed } = setup();
    controller.pushLive(makeEvent(1, "session.started"));
    controller.pushLive(makeEvent(2, "phase.started", { phase: "answer", round: 1 }));
    controller.pushProgress(live("call.started"));
    controller.pushProgress(live("call.delta", { text: "keep" }));
    controller.stepBack();
    pushed.length = 0;
    controller.toEnd();
    expect(pushed.map((event) => event.type).slice(-2)).toEqual(["call.started", "call.delta"]);
    expect(controller.getSnapshot().streams[0]!.text).toBe("keep");
  });

  it("a finished log has no streams, and an ended session's progress is ignored", () => {
    const { controller } = setup();
    controller.load([logged(1, "call.started")]);
    controller.pushProgress(live("call.delta", { text: "late" }));
    expect(controller.getSnapshot().streams).toEqual([]);
  });

  it("keeps the same applied list while only a stream changes", () => {
    const { controller } = setup();
    controller.pushLive(makeEvent(1, "session.started"));
    controller.pushProgress(live("call.started"));
    const first = controller.getSnapshot().applied;
    controller.pushProgress(live("call.delta", { text: "x" }));
    expect(controller.getSnapshot().applied).toBe(first);
  });
});
