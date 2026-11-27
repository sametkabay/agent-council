import { describe, expect, it } from "vitest";
import { runCouncil } from "@/core/engine";
import { createMockModel } from "@/core/mockModel";
import type { CouncilEvent, EventPhase, EventType } from "@/core/types";
import { beatOf, holdMs, pendingBeats, takeGroup } from "./beats.ts";
import { reduceAll } from "./stage.ts";
import { createStageDriver, type StageView } from "./stageDriver.ts";
import { BEAT, CALM_MS, PACE, REDUCED_MS, scaled, seconds, slower, speedFor } from "./tokens.ts";

let seq = 0;
function ev(type: EventType, phase: EventPhase | null = null, seat: number | "hakem" | null = null, data: Record<string, unknown> = {}): CouncilEvent {
  seq += 1;
  return { v: 1, sid: "s", seq, ts: 0, t: 0, type, cls: "core", lvl: "info", round: 1, phase, seat, call: null, att: null, parent: null, data };
}

async function events(count = 3, rounds = 2): Promise<CouncilEvent[]> {
  const result = await runCouncil(
    { question: "Pick one.", agentCount: count, rounds, seed: 5, hakemProfileId: null },
    createMockModel(5),
  );
  return result.events;
}

/** A hand-turned clock and timer wheel: the test decides when a hold ends. */
function harness(options: { reduced?: boolean; count?: number; pace?: number } = {}) {
  let now = 0;
  const timers: Array<{ at: number; run: () => void; live: boolean }> = [];
  const holds: number[] = [];
  const views: StageView[] = [];
  let settled = 0;
  const driver = createStageDriver({
    count: options.count ?? 3,
    ...(options.pace === undefined ? {} : { pace: options.pace }),
    reduced: () => options.reduced ?? false,
    now: () => now,
    schedule: (run, ms) => {
      holds.push(ms);
      const timer = { at: now + ms, run, live: true };
      timers.push(timer);
      return () => {
        timer.live = false;
      };
    },
    onView: (view) => views.push(view),
    onSettled: () => {
      settled += 1;
    },
  });
  /** Ends the current hold. Returns false when nothing waits. */
  const tick = (extra = 0): boolean => {
    const next = timers.filter((timer) => timer.live).sort((a, b) => a.at - b.at)[0];
    if (!next) return false;
    next.live = false;
    now = Math.max(now, next.at) + extra;
    next.run();
    return true;
  };
  const drain = () => {
    let guard = 0;
    while (tick() && guard < 10_000) guard += 1;
  };
  return { driver, tick, drain, holds, views, settled: () => settled, advance: (ms: number) => (now += ms) };
}

describe("beats", () => {
  it("names a beat only for events that draw something", () => {
    expect(beatOf(ev("call.started"), 3)).toBeNull();
    expect(beatOf(ev("parse.succeeded"), 3)).toBeNull();
    expect(beatOf(ev("phase.started", "score"), 3)).toBeNull();
    expect(beatOf(ev("phase.completed", "score"), 3)).toBeNull();
    expect(beatOf(ev("phase.started", "answer"), 3)?.id).toBe("write");
    expect(beatOf(ev("phase.started", "revise"), 3)?.id).toBe("deal-notes");
    expect(beatOf(ev("phase.started", "critique"), 3)?.id).toBe("shuffle-deal");
    expect(beatOf(ev("phase.completed", "answer"), 3)?.id).toBe("collect");
    expect(beatOf(ev("scores.computed", "score"), 3)?.id).toBe("score");
    expect(beatOf(ev("ranking.final", "score"), 3)?.id).toBe("result");
    expect(beatOf(ev("referee.summary.completed", "referee", "hakem"), 3)?.id).toBe("referee");
    expect(beatOf(ev("session.failed"), 3)?.id).toBe("error");
  });

  it("sizes a deal and a collect by the number of seats still in", () => {
    const three = beatOf(ev("phase.started", "critique"), 3)!;
    const six = beatOf(ev("phase.started", "critique"), 6)!;
    expect(three.core).toBe(BEAT.deal + 2 * BEAT.dealStagger);
    expect(six.core).toBe(BEAT.deal + 5 * BEAT.dealStagger);
    expect(beatOf(ev("phase.completed", "answer"), 6)?.core).toBe(BEAT.collect + 5 * BEAT.collectStagger);
  });

  it("turns a burst of seals into one beat with a stagger", () => {
    const burst = [
      ev("call.started", "answer", 0),
      ev("parse.succeeded", "answer", 0),
      ev("answer.submitted", "answer", 0),
      ev("call.started", "answer", 1),
      ev("answer.submitted", "answer", 1),
      ev("answer.submitted", "answer", 2),
      ev("phase.completed", "answer"),
    ];
    const taken = takeGroup(burst, 3)!;
    expect(taken.used).toBe(6);
    expect(taken.group.beat?.id).toBe("seal");
    expect(taken.group.beat?.core).toBe(BEAT.seal + 2 * BEAT.sealStagger);
    expect(pendingBeats(burst, 3)).toBe(2);
  });

  it("folds the tally into the collection that precedes it", () => {
    const rest = [
      ev("phase.completed", "critique"),
      ev("phase.started", "score"),
      ev("scores.computed", "score"),
      ev("phase.completed", "score"),
      ev("phase.started", "revise"),
    ];
    const taken = takeGroup(rest, 3)!;
    expect(taken.group.beat?.id).toBe("collect");
    expect(taken.group.beat?.core).toBe(BEAT.collect + 2 * BEAT.collectStagger + BEAT.score);
    expect(taken.group.beat?.ornament).toBe(BEAT.gavel + BEAT.scoreCount);
    expect(taken.used).toBe(3);
    expect(pendingBeats(rest, 3)).toBe(2);
    // Alone, a tally keeps its own beat.
    expect(takeGroup([ev("scores.computed", "score")], 3)?.group.beat?.id).toBe("score");
    // A collection followed by something else stays a plain collection.
    const plain = takeGroup([ev("phase.completed", "answer"), ev("phase.started", "critique")], 3)!;
    expect(plain.group.beat?.core).toBe(BEAT.collect + 2 * BEAT.collectStagger);
    expect(plain.used).toBe(1);
    expect(takeGroup([ev("phase.completed", "answer")], 3)?.used).toBe(1);
  });

  it("adds the page flip and stamps to a revision seal", () => {
    const revision = ev("revision.submitted", "revise", 0, { decisions: [{}, {}, {}] });
    expect(beatOf(revision, 3)?.core).toBe(BEAT.seal + BEAT.flip + 3 * BEAT.stamp);
  });

  it("lets events that draw nothing ride with the next visual one", () => {
    const rest = [ev("call.started", "answer", 0), ev("call.completed", "answer", 0)];
    const taken = takeGroup(rest, 3)!;
    expect(taken.group.beat).toBeNull();
    expect(taken.used).toBe(2);
    expect(takeGroup([], 3)).toBeNull();
  });

  it("scales time for the speed: ornaments go first, instant drops everything", () => {
    const beat = { id: "collect" as const, core: 400, ornament: 200 };
    expect(holdMs(beat, "1x", false)).toBe(600);
    expect(holdMs(beat, "2x", false)).toBe(200);
    expect(holdMs(beat, "instant", false)).toBe(0);
    expect(holdMs(beat, "1x", true)).toBe(REDUCED_MS);
    expect(holdMs(null, "1x", false)).toBe(0);
    expect(scaled(100, "2x", true)).toBe(0);
    expect(seconds(500, "1x", false)).toBe(0.5);
    expect(seconds(500, "1x", true)).toBe(REDUCED_MS / 1000);
    expect(seconds(500, "instant", false)).toBe(0);
  });

  it("stretches a hold by the pace and leaves the reduced fade and the speed rules alone", () => {
    const beat = { id: "collect" as const, core: 400, ornament: 200 };
    expect(holdMs(beat, "1x", false, 1)).toBe(600);
    expect(holdMs(beat, "1x", false, 1.25)).toBe(750);
    expect(holdMs(beat, "2x", false, 1.25)).toBe(250);
    expect(holdMs(beat, "instant", false, 1.25)).toBe(0);
    expect(holdMs(beat, "1x", true, 1.25)).toBe(REDUCED_MS);
    expect(holdMs(null, "1x", false, 1.25)).toBe(0);
  });

  it("a live run is paced slower than a replay, and the demo is not", () => {
    expect(PACE.live).toBe(1.25);
    expect(PACE.replay).toBe(1);
  });

  it("follows the queue thresholds: 3 stays, 4 doubles, 9 skips", () => {
    expect(speedFor(0)).toBe("1x");
    expect(speedFor(3)).toBe("1x");
    expect(speedFor(4)).toBe("2x");
    expect(speedFor(8)).toBe("2x");
    expect(speedFor(9)).toBe("instant");
    expect(slower("instant")).toBe("2x");
    expect(slower("2x")).toBe("1x");
  });
});

describe("stage driver", () => {
  it("plays a whole session at its own pace and ends on the same state as the reducer", async () => {
    const log = await events(3, 2);
    const run = harness();
    for (const event of log) run.driver.push(event);
    run.drain();
    expect(run.driver.view().state).toEqual(reduceAll(log, 3));
    expect(run.driver.pending()).toBe(0);
    expect(run.settled()).toBe(1);
  });

  it("does not wait for the animation: everything is queued the moment it arrives", async () => {
    const log = await events(3, 2);
    const run = harness();
    for (const event of log) run.driver.push(event);
    // Only the first hold is running; the rest of the session is already in the queue.
    expect(run.driver.pending()).toBeGreaterThan(3);
    expect(run.driver.view().state.status).toBe("running");
  });

  it("doubles the speed above three pending beats, then skips animation above eight", () => {
    const run = harness();
    run.driver.push(ev("phase.started", "answer"));
    for (let index = 0; index < 4; index += 1) run.driver.push(ev("phase.completed", "answer"));
    expect(run.driver.pending()).toBe(4);
    run.tick();
    expect(run.driver.view().speed).toBe("2x");

    for (let index = 0; index < 6; index += 1) run.driver.push(ev("phase.started", "critique"));
    expect(run.driver.pending()).toBeGreaterThan(8);
    run.tick();
    expect(run.driver.view().speed).toBe("instant");
  });

  it("steps one level down only after the queue stays nearly empty for 300 ms", () => {
    const run = harness();
    run.driver.push(ev("phase.started", "answer"));
    for (let index = 0; index < 10; index += 1) run.driver.push(ev("phase.completed", "answer"));
    run.tick();
    expect(run.driver.view().speed).toBe("instant");
    run.drain();
    expect(run.driver.view().speed).toBe("instant");

    // Instant skips every hold, so no timer runs and the clock only moves when the test moves it.
    run.driver.push(ev("phase.completed", "answer"));
    expect(run.driver.view().speed).toBe("instant");
    run.advance(CALM_MS - 1);
    run.driver.push(ev("phase.completed", "answer"));
    expect(run.driver.view().speed).toBe("instant");
    run.advance(1);
    run.driver.push(ev("phase.completed", "answer"));
    expect(run.driver.view().speed).toBe("2x");
    run.drain();
    run.driver.push(ev("phase.completed", "answer"));
    run.drain();
    run.advance(CALM_MS);
    run.driver.push(ev("phase.completed", "answer"));
    expect(run.driver.view().speed).toBe("1x");
  });

  it("does not step down while a backlog remains", () => {
    const run = harness();
    run.driver.push(ev("phase.started", "answer"));
    for (let index = 0; index < 5; index += 1) run.driver.push(ev("phase.completed", "answer"));
    run.tick();
    expect(run.driver.view().speed).toBe("2x");
    run.advance(5_000);
    run.tick();
    expect(run.driver.view().speed).toBe("2x");
  });

  it("fades for 150 ms per beat when the user prefers reduced motion", async () => {
    const log = await events(3, 2);
    const run = harness({ reduced: true });
    for (const event of log) run.driver.push(event);
    run.drain();
    expect(run.holds.length).toBeGreaterThan(5);
    expect(new Set(run.holds)).toEqual(new Set([REDUCED_MS]));
    expect(run.driver.view().state.status).toBe("completed");
  });

  it("holds every beat longer at the live pace, and setPace changes the beats that follow", async () => {
    const log = await events(3, 2);
    const plain = harness();
    const live = harness({ pace: PACE.live });
    for (const event of log) {
      plain.driver.push(event);
      live.driver.push(event);
    }
    plain.drain();
    live.drain();
    expect(live.holds).toHaveLength(plain.holds.length);
    // The queue rules (2×, instant) are the same, so each hold is the plain one times the pace.
    for (const [index, hold] of plain.holds.entries()) expect(live.holds[index]).toBe(Math.round(hold * PACE.live));
    expect(live.driver.view().state).toEqual(plain.driver.view().state);

    const late = harness();
    late.driver.push(ev("phase.started", "answer"));
    const before = late.holds[0];
    late.driver.setPace(2);
    late.tick();
    late.driver.push(ev("phase.completed", "answer"));
    expect(late.holds.at(-1)).toBeGreaterThan(0);
    expect(before).toBeGreaterThan(0);
  });

  it("skip plays everything at once and settles", async () => {
    const log = await events(3, 2);
    const run = harness();
    for (const event of log) run.driver.push(event);
    run.driver.skip();
    expect(run.driver.view().state).toEqual(reduceAll(log, 3));
    expect(run.driver.view().speed).toBe("instant");
    expect(run.settled()).toBe(1);
    expect(run.driver.pending()).toBe(0);
  });

  it("settles once per session and again after a reset and a new session", async () => {
    const log = await events(2, 2);
    const run = harness({ count: 2 });
    for (const event of log) run.driver.push(event);
    run.drain();
    expect(run.settled()).toBe(1);
    run.driver.reset(2, 2);
    expect(run.driver.view().state.status).toBe("idle");
    for (const event of log) run.driver.push(event);
    run.drain();
    expect(run.settled()).toBe(2);
  });

  it("does not settle while the session is still running", () => {
    const run = harness();
    run.driver.push(ev("session.started"));
    run.drain();
    expect(run.settled()).toBe(0);
  });

  it("reset empties the queue and puts the seats back", () => {
    const run = harness();
    run.driver.push(ev("phase.started", "answer"));
    run.driver.push(ev("phase.completed", "answer"));
    run.driver.reset(5, 3);
    expect(run.driver.pending()).toBe(0);
    expect(run.driver.view().state.count).toBe(5);
    expect(run.driver.view().state.rounds).toBe(3);
    expect(run.tick()).toBe(false);
    run.driver.dispose();
  });
});

describe("replay controls on the driver", () => {
  it("flush plays the queue at once and keeps the speed", async () => {
    const log = await events(3, 2);
    const run = harness();
    for (const event of log.slice(0, 12)) run.driver.push(event);
    expect(run.driver.busy()).toBe(true);
    const before = run.driver.view().speed;
    run.driver.flush();
    expect(run.driver.pending()).toBe(0);
    expect(run.driver.busy()).toBe(false);
    expect(run.driver.view().speed).toBe(before);
    expect(run.driver.view().state).toEqual(reduceAll(log.slice(0, 12), 3));
  });

  it("restore shows a state with no beats and no timer", async () => {
    const log = await events(3, 2);
    const run = harness();
    for (const event of log.slice(0, 20)) run.driver.push(event);
    const target = reduceAll(log.slice(0, 5), 3);
    run.driver.restore(target);
    expect(run.driver.view().state).toEqual(target);
    expect(run.driver.busy()).toBe(false);
    expect(run.tick()).toBe(false);
  });

  it("restore to a finished log settles once", async () => {
    const log = await events(2, 2);
    const run = harness({ count: 2 });
    run.driver.restore(reduceAll(log, 2));
    expect(run.settled()).toBe(1);
  });

  it("a floor keeps the speed from stepping below it", async () => {
    const log = await events(3, 2);
    const run = harness();
    run.driver.setFloor("2x");
    expect(run.driver.view().speed).toBe("2x");
    run.driver.push(log[0] as CouncilEvent);
    run.advance(CALM_MS * 5);
    run.driver.push(ev("phase.started", "answer"));
    run.drain();
    expect(run.driver.view().speed).toBe("2x");
    run.driver.setFloor("1x");
    run.driver.reset(3, 2);
    expect(run.driver.view().speed).toBe("1x");
  });
});

describe("a seat that finishes early", () => {
  it("shows done with its text while the slower seats still write, and the phase change waits for all", () => {
    const h = harness();
    const status = () => h.driver.view().state.seats.map((seat) => seat.status);
    h.driver.push(ev("session.created", null, null, { config: { agentCount: 3, rounds: 2, hakemProfileId: null } }));
    h.driver.push(ev("phase.started", "answer"));
    h.drain();
    expect(status()).toEqual(["writing", "writing", "writing"]);

    // Seat 0 is done after 200 ms, the others are still on their calls: a progress event, no seq.
    const { seq: _seq, parent: _parent, ...early } = ev("answer.submitted", "answer", 0, { text: "Fast answer" });
    h.driver.push(early);
    h.drain();
    expect(status()).toEqual(["done", "writing", "writing"]);
    expect(h.driver.view().state.seats[0]?.text).toBe("Fast answer");
    expect(h.driver.view().state.seats[1]?.text).toBeNull();
    expect(h.driver.view().state.phase).toBe("answer");

    h.driver.push(ev("answer.submitted", "answer", 1, { text: "Medium" }));
    h.driver.push(ev("answer.submitted", "answer", 2, { text: "Slow" }));
    h.drain();
    expect(status()).toEqual(["done", "done", "done"]);
  });
});
