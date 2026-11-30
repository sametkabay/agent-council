import { describe, expect, it } from "vitest";
import type { CouncilEvent } from "@/core/types";
import { initialStage, reduceAll, type StageState } from "@/hall/stage";
import { makeEvent, sampleEvents } from "@/testing/sampleEvents";
import { BUSY_POLL_MS, ReplayController, STEP_WAIT_MS, eventsUpTo, type StageControl } from "./controller";

/** A stage double that records what the controller asks of the hall. */
function fakeStage() {
  const calls: string[] = [];
  let busy = false;
  const stage: StageControl & { shown: StageState | null; floor: string } = {
    shown: null,
    floor: "1x",
    push: (event) => calls.push(`push:${(event as CouncilEvent).seq ?? "live"}`),
    flush: () => calls.push("flush"),
    restore: (state) => {
      stage.shown = state;
      calls.push(`restore:${state.status}:${state.round}`);
    },
    busy: () => busy,
    setFloor: (floor) => {
      stage.floor = floor;
    },
  };
  return { stage, calls, setBusy: (value: boolean) => (busy = value) };
}

function clock() {
  const timers: Array<{ ms: number; run: () => void; live: boolean }> = [];
  return {
    schedule: (run: () => void, ms: number) => {
      const timer = { ms, run, live: true };
      timers.push(timer);
      return () => {
        timer.live = false;
      };
    },
    /** Fires the oldest live timer and returns its delay. */
    fire: (): number | null => {
      const timer = timers.find((item) => item.live);
      if (!timer) return null;
      timer.live = false;
      timer.run();
      return timer.ms;
    },
    live: () => timers.filter((timer) => timer.live).length,
  };
}

function setup() {
  const events = sampleEvents();
  const stage = fakeStage();
  const time = clock();
  const controller = new ReplayController({ stage: stage.stage, count: 3, rounds: 2, schedule: time.schedule });
  return { events, controller, stage, time };
}

describe("replay controller", () => {
  it("loads a log paused before the first event with an empty hall", () => {
    const { controller, events, stage } = setup();
    controller.load(events);
    const snap = controller.getSnapshot();
    expect(snap.cursor.seq).toBe(0);
    expect(snap.position).toBe(0);
    expect(snap.total).toBe(events.length);
    expect(snap.playing).toBe(false);
    expect(snap.live).toBe(false);
    expect(snap.applied).toEqual([]);
    expect(stage.stage.shown?.seats).toHaveLength(3);
    expect(stage.stage.shown?.status).toBe("idle");
  });

  it("opens on the last step with the finished hall, paused, when asked to (a finished session)", () => {
    const { controller, events, stage, time } = setup();
    controller.load(events, { at: "end" });
    const snap = controller.getSnapshot();
    expect(snap.position).toBe(snap.total);
    expect(snap.playing).toBe(false);
    expect(snap.cursor.seq).toBe(events.at(-1)?.seq);
    expect(stage.stage.shown?.status).toBe("completed");
    expect(time.live()).toBe(0);
  });

  it("opens on the step of a given seq (a failed session: the failed call)", () => {
    const { controller, events, stage } = setup();
    controller.load(events, { at: { seq: 46 } });
    expect(controller.getSnapshot().cursor.seq).toBe(46);
    expect(stage.stage.shown).toEqual(reduceAll(eventsUpTo(events, 46), 3));
    // Past the end clamps to the last step; before the first to the start.
    controller.load(events, { at: { seq: 99_999 } });
    expect(controller.getSnapshot().cursor.seq).toBe(events.at(-1)?.seq);
    controller.load(events, { at: { seq: -3 } });
    expect(controller.getSnapshot().position).toBe(0);
  });

  it("Play on a replay that opened on its last step starts it again from the beginning", () => {
    const { controller, events } = setup();
    controller.load(events, { at: "end" });
    controller.play();
    const snap = controller.getSnapshot();
    expect(snap.playing).toBe(true);
    expect(snap.position).toBeLessThanOrEqual(1);
  });

  it("a step forward hands the one event to the hall; the beats of the step before finish first", () => {
    const { controller, events, stage, time } = setup();
    controller.load(events);
    stage.calls.length = 0;
    controller.stepForward();
    expect(stage.calls).toEqual(["flush", "push:1"]);
    expect(controller.getSnapshot().position).toBe(1);
    expect(time.live()).toBe(0);
  });

  it("a step back rebuilds the hall at once and never plays beats backwards", () => {
    const { controller, events, stage } = setup();
    controller.load(events);
    controller.seek(35);
    stage.calls.length = 0;
    controller.stepBack();
    expect(stage.calls).toEqual(["restore:running:1"]);
    expect(stage.stage.shown).toEqual(reduceAll(events.slice(0, events.findIndex((event) => event.seq === 35)), 3));
  });

  it("a jump (seek, start, end) rebuilds the same state the reducer gives", () => {
    const { controller, events, stage } = setup();
    controller.load(events);
    controller.seek(46);
    expect(stage.stage.shown).toEqual(reduceAll(eventsUpTo(events, 46), 3));
    expect(controller.getSnapshot().cursor.seq).toBe(46);
    controller.toEnd();
    expect(stage.stage.shown?.status).toBe("completed");
    controller.toStart();
    // Before the first event the table is empty, but it already knows its seats and the referee chair.
    expect(stage.stage.shown).toEqual({ ...initialStage(3, 2), referee: "idle" });
  });

  it("the session state at the cursor is the same reducer as a finished session", () => {
    const { controller, events } = setup();
    controller.load(events);
    controller.toEnd();
    expect(controller.state().status).toBe("completed");
    expect(controller.state().winnerSeat).toBe(2);
    controller.seek(20);
    expect(controller.state().status).toBe("running");
  });

  it("phase jumps land on phase.started and stop at the ends", () => {
    const { controller, events } = setup();
    controller.load(events);
    controller.nextPhase();
    expect(controller.getSnapshot().cursor.seq).toBe(3);
    controller.nextPhase();
    expect(controller.getSnapshot().cursor.seq).toBe(17);
    controller.previousPhase();
    expect(controller.getSnapshot().cursor.seq).toBe(3);
    controller.previousPhase();
    expect(controller.getSnapshot().cursor.seq).toBe(0);
    controller.seek(events.at(-1)!.seq);
    controller.nextPhase();
    expect(controller.getSnapshot().position).toBe(events.length);
  });

  it("plays step by step with the wait of the speed, and stops at the end", () => {
    const { controller, events, time } = setup();
    controller.load(events.slice(0, 4));
    controller.play();
    expect(controller.getSnapshot().playing).toBe(true);
    expect(controller.getSnapshot().position).toBe(1);
    expect(time.fire()).toBe(STEP_WAIT_MS["1x"]);
    expect(controller.getSnapshot().position).toBe(2);
    controller.setSpeed("instant");
    expect(time.fire()).toBe(STEP_WAIT_MS["1x"]);
    expect(controller.getSnapshot()).toMatchObject({ position: 4, playing: false });
    expect(time.live()).toBe(0);
  });

  it("waits while the hall still plays the last step", () => {
    const { controller, events, stage, time } = setup();
    controller.load(events);
    controller.play();
    stage.setBusy(true);
    expect(time.fire()).toBe(STEP_WAIT_MS["1x"]);
    expect(controller.getSnapshot().position).toBe(1);
    expect(time.fire()).toBe(BUSY_POLL_MS);
    expect(controller.getSnapshot().position).toBe(1);
    stage.setBusy(false);
    expect(time.fire()).toBe(BUSY_POLL_MS);
    expect(controller.getSnapshot().position).toBe(2);
  });

  it("any manual move pauses; play at the end starts over", () => {
    const { controller, events, time } = setup();
    controller.load(events.slice(0, 6));
    controller.play();
    controller.stepBack();
    expect(controller.getSnapshot().playing).toBe(false);
    expect(time.live()).toBe(0);
    controller.toEnd();
    controller.play();
    expect(controller.getSnapshot()).toMatchObject({ playing: true, position: 1 });
    controller.pause();
    expect(controller.getSnapshot().playing).toBe(false);
    controller.togglePlay();
    expect(controller.getSnapshot().playing).toBe(true);
    controller.togglePlay();
    expect(controller.getSnapshot().playing).toBe(false);
  });

  it("the speed sets the hall's floor", () => {
    const { controller, stage } = setup();
    controller.setSpeed("2x");
    expect(stage.stage.floor).toBe("2x");
    controller.setSpeed("instant");
    expect(stage.stage.floor).toBe("instant");
    controller.setSpeed("off");
    expect(stage.stage.floor).toBe("1x");
    expect(controller.getSnapshot().speed).toBe("off");
  });

  it("'instant' plays to the last step at once, without waiting between steps", () => {
    const { controller, events, stage, time } = setup();
    controller.load(events);
    controller.setSpeed("instant");
    controller.play();
    const snap = controller.getSnapshot();
    expect(snap).toMatchObject({ playing: false, position: snap.total });
    expect(time.live()).toBe(0);
    expect(stage.stage.shown).toEqual(reduceAll(events, 3));
  });

  it("a live session follows its end and the hall plays each event", () => {
    const { controller, events, stage } = setup();
    controller.startLive();
    stage.calls.length = 0;
    for (const event of events.slice(0, 3)) controller.pushLive(event);
    expect(stage.calls).toEqual(["push:1", "push:2", "push:3"]);
    const snap = controller.getSnapshot();
    expect(snap).toMatchObject({ live: true, atLive: true, position: 3, behind: 0 });
  });

  it("stepping back in a live session freezes the position while events keep arriving", () => {
    const { controller, events, stage } = setup();
    controller.startLive();
    for (const event of events.slice(0, 10)) controller.pushLive(event);
    controller.stepBack();
    stage.calls.length = 0;
    for (const event of events.slice(10, 14)) controller.pushLive(event);
    const snap = controller.getSnapshot();
    expect(snap.cursor.seq).toBe(9);
    expect(snap.behind).toBe(4);
    expect(snap.atLive).toBe(false);
    expect(snap.all).toHaveLength(14);
    expect(stage.calls).toEqual([]);
    controller.toEnd();
    expect(controller.getSnapshot()).toMatchObject({ atLive: true, behind: 0, position: 14 });
    expect(stage.stage.shown).toEqual(reduceAll(events.slice(0, 14), 3));
    stage.calls.length = 0;
    controller.pushLive(events[14]!);
    expect(stage.calls).toEqual(["push:15"]);
  });

  it("the position counts steps like the total: trace grows the log, never the count past the total", () => {
    const { controller, events } = setup();
    controller.startLive();
    for (const event of events) {
      controller.pushLive(event);
      const snap = controller.getSnapshot();
      expect(snap.position).toBeLessThanOrEqual(snap.total);
    }
    const core = events.filter((event) => event.cls === "core").length;
    expect(controller.getSnapshot()).toMatchObject({ position: core, total: core, all: expect.any(Array) });
    expect(controller.getSnapshot().all).toHaveLength(events.length);
    controller.toStart();
    controller.toEnd();
    expect(controller.getSnapshot()).toMatchObject({ position: core, total: core });
  });

  it("live play catches up with the end and stops", () => {
    const { controller, events, time } = setup();
    controller.startLive();
    for (const event of events.slice(0, 5)) controller.pushLive(event);
    controller.seek(2);
    controller.play();
    while (time.fire() !== null);
    expect(controller.getSnapshot()).toMatchObject({ playing: false, atLive: true, position: 5 });
  });

  it("trace events are not steps until asked for", () => {
    const { controller, events } = setup();
    const trace: CouncilEvent = makeEvent(events.length + 1, "call.delta", { call: "answer.1.0", att: 1, phase: "answer", round: 1, seat: 0, data: { text: "x" } });
    controller.load([...events, trace]);
    expect(controller.getSnapshot()).toMatchObject({ total: events.length, includeTrace: false });
    controller.setIncludeTrace(true);
    expect(controller.getSnapshot().total).toBe(events.length + 1);
    controller.setIncludeTrace(true);
    controller.setIncludeTrace(false);
    expect(controller.getSnapshot().total).toBe(events.length);
  });

  it("a live trace event does not move the cursor", () => {
    const { controller, events } = setup();
    controller.startLive();
    controller.pushLive(events[0]!);
    controller.pushLive(makeEvent(2, "call.raw", { call: "answer.1.0", data: { text: "x" } }));
    expect(controller.getSnapshot()).toMatchObject({ position: 1, behind: 0 });
    expect(controller.getSnapshot().all).toHaveLength(2);
  });

  it("notifies subscribers and hands out a stable snapshot between changes", () => {
    const { controller, events } = setup();
    let notified = 0;
    const off = controller.subscribe(() => (notified += 1));
    controller.load(events);
    const first = controller.getSnapshot();
    expect(controller.getSnapshot()).toBe(first);
    controller.stepForward();
    expect(notified).toBe(2);
    expect(controller.getSnapshot()).not.toBe(first);
    off();
    controller.stepForward();
    expect(notified).toBe(2);
  });

  it("follows the setup form for the empty table", () => {
    const { controller, stage } = setup();
    controller.configure(5, 3);
    controller.startLive();
    expect(stage.stage.shown?.count).toBe(5);
    expect(stage.stage.shown?.rounds).toBe(3);
  });

  it("dispose stops a running replay", () => {
    const { controller, events, time } = setup();
    controller.load(events);
    controller.play();
    controller.dispose();
    expect(time.live()).toBe(0);
  });
});

describe("live progress", () => {
  const key = { round: 1, phase: "answer" as const, call: "answer.1.0", att: 1 };

  function progressOf(event: CouncilEvent) {
    const { seq: _seq, parent: _parent, ...live } = event;
    return live;
  }

  it("plays a seat's event in the hall at once and leaves the log alone", () => {
    const { controller, stage } = setup();
    controller.startLive();
    stage.calls.length = 0;
    controller.pushProgress(progressOf(makeEvent(9, "answer.submitted", { ...key, seat: 0, data: { text: "x" } })));
    expect(stage.calls).toEqual(["push:live"]);
    const snap = controller.getSnapshot();
    expect(snap.all).toHaveLength(0);
    expect(snap.position).toBe(0);
  });

  it("does not play the same event a second time when the log catches up", () => {
    const { controller, stage } = setup();
    controller.startLive();
    const event = makeEvent(1, "answer.submitted", { ...key, seat: 0, data: { text: "x" } });
    controller.pushProgress(progressOf(event));
    stage.calls.length = 0;
    controller.pushLive(event);
    expect(stage.calls).toEqual([]);
    expect(controller.getSnapshot()).toMatchObject({ position: 1, atLive: true });
    // An event that never had progress still plays.
    controller.pushLive(makeEvent(2, "phase.completed", { round: 1, phase: "answer" }));
    expect(stage.calls).toEqual(["push:2"]);
  });

  it("keeps progress made while the cursor sits behind the end and shows it on the way back", () => {
    const { controller, stage, events } = setup();
    controller.startLive();
    for (const event of events.slice(0, 5)) controller.pushLive(event);
    controller.stepBack();
    stage.calls.length = 0;
    const event = makeEvent(6, "answer.submitted", { ...key, seat: 0, data: { text: "x" } });
    controller.pushProgress(progressOf(event));
    expect(stage.calls).toEqual([]);
    controller.toEnd();
    expect(stage.calls).toContain("push:live");
    stage.calls.length = 0;
    controller.pushLive(event);
    expect(stage.calls).toEqual([]);
  });

  it("a running call that fails is ended as failed, a stopped one as cancelled, and a retry runs again (ui-ux-v4 §4.1)", () => {
    const { controller } = setup();
    controller.startLive();
    const stream = () => controller.getSnapshot().streams.find((entry) => entry.call === key.call);
    controller.pushProgress(progressOf(makeEvent(1, "call.started", { ...key, seat: 0 })));
    controller.pushProgress(progressOf(makeEvent(2, "call.failed", { ...key, seat: 0, data: { message: "HTTP 404: model does not exist", latencyMs: 14 } })));
    expect(stream()).toMatchObject({ done: true, ended: "failed" });
    controller.pushProgress(progressOf(makeEvent(3, "call.started", { ...key, seat: 0, att: 2 })));
    expect(stream()?.done).toBe(false);
    expect(stream()?.ended).toBeUndefined();
    controller.pushProgress(progressOf(makeEvent(4, "call.failed", { ...key, seat: 0, att: 2, data: { message: "Cancelled" } })));
    expect(stream()).toMatchObject({ done: true, ended: "cancelled" });
  });

  describe("a restore erases the effect of progress the log has not caught up with", () => {
    const event = makeEvent(6, "answer.submitted", { ...key, seat: 0, data: { text: "x" } });

    function liveWithProgress() {
      const ctx = setup();
      ctx.controller.startLive();
      for (const e of ctx.events.slice(0, 5)) ctx.controller.pushLive(e);
      ctx.controller.pushProgress(progressOf(event));
      ctx.stage.calls.length = 0;
      return ctx;
    }

    it("plays it again when the cursor returns to the live end (one step back)", () => {
      const { controller, stage } = liveWithProgress();
      controller.stepBack();
      controller.toEnd();
      expect(stage.calls.filter((call) => call === "push:live")).toHaveLength(1);
      stage.calls.length = 0;
      controller.pushLive(event);
      expect(stage.calls).toEqual([]);
      expect(controller.getSnapshot()).toMatchObject({ atLive: true, position: 6 });
    });

    it("plays it again after a seek that restores the hall", () => {
      const { controller, stage } = liveWithProgress();
      controller.seek(2);
      expect(stage.calls.filter((call) => call === "push:live")).toHaveLength(0);
      controller.toEnd();
      expect(stage.calls.at(-1)).toBe("push:live");
      stage.calls.length = 0;
      controller.pushLive(event);
      expect(stage.calls).toEqual([]);
    });

    it("plays it again after the trace switch restores the hall at the live end", () => {
      const { controller, stage } = liveWithProgress();
      controller.setIncludeTrace(true);
      expect(stage.calls).toEqual(["restore:running:1", "push:live"]);
      stage.calls.length = 0;
      controller.pushLive(event);
      expect(stage.calls).toEqual([]);
    });

    it("does not replay what the log already holds", () => {
      const { controller, stage } = liveWithProgress();
      controller.pushLive(event);
      stage.calls.length = 0;
      controller.stepBack();
      controller.toEnd();
      expect(stage.calls).not.toContain("push:live");
    });
  });
});

describe("replay controller: a call cut short", () => {
  it("opens a stopped session with the partial reply of the call it cut short on the hall", () => {
    const { controller, stage } = setup();
    const events: CouncilEvent[] = [
      makeEvent(1, "session.created", { data: { question: "q", seed: 1, config: { agentCount: 2 } } }),
      makeEvent(2, "phase.started", { phase: "answer", round: 1, data: {} }),
      makeEvent(3, "call.started", { seat: 0, phase: "answer", round: 1, call: "answer.1.0", att: 1, data: { prompt: "p" } }),
      makeEvent(4, "call.failed", { seat: 0, phase: "answer", round: 1, call: "answer.1.0", att: 1, lvl: "error", data: { message: "Cancelled", latencyMs: 50, partialText: "Close the street" } }),
      makeEvent(5, "session.failed", { data: { code: "call_failed", message: "answer.1.0 failed: Cancelled" } }),
    ];
    controller.load(events, { at: "end" });
    const seat = stage.stage.shown!.seats[0]!;
    expect(seat.failed).toBe(true);
    expect(seat.stream.raw).toBe("Close the street");
    expect(stage.stage.shown!.status).toBe("failed");
  });
});
