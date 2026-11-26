import { describe, expect, it } from "vitest";
import { replaySession } from "@/core/replay";
import { sampleEvents } from "@/testing/sampleEvents";
import {
  append,
  appliedCount,
  appliedEvents,
  atEnd,
  atStart,
  createCursor,
  createLiveCursor,
  cursorState,
  gapBefore,
  isLive,
  peekNext,
  play,
  seekTo,
  stepBack,
  stepForward,
  toEnd,
  toStart,
} from "./cursor.ts";

const events = sampleEvents();
const instant = async () => undefined;

describe("replay cursor", () => {
  it("starts at the end by default and before the first event on request", () => {
    expect(atEnd(createCursor(events))).toBe(true);
    const start = createCursor(events, { at: "start" });
    expect(atStart(start)).toBe(true);
    expect(appliedCount(start)).toBe(0);
    expect(cursorState(start).status).toBe("running");
    expect(cursorState(start).rounds).toEqual([]);
    expect(createCursor([]).seq).toBe(0);
  });

  it("steps forward and back over seq and clamps at both ends", () => {
    let cursor = createCursor(events, { at: "start" });
    cursor = stepForward(cursor);
    expect(cursor.seq).toBe(events[0]?.seq);
    cursor = stepForward(cursor, 3);
    expect(appliedCount(cursor)).toBe(4);
    cursor = stepBack(cursor, 2);
    expect(appliedCount(cursor)).toBe(2);
    expect(stepBack(cursor, 99).seq).toBe(0);
    expect(stepForward(cursor, 99).seq).toBe(events.at(-1)?.seq);
    expect(stepForward(createCursor(events), 1)).toEqual(createCursor(events));
    expect(stepForward(cursor, -4)).toBe(cursor);
    expect(toStart(toEnd(cursor)).seq).toBe(0);
    expect(toEnd(cursor).seq).toBe(events.at(-1)?.seq);
  });

  it("seeks to a seq, landing on the last event at or before it", () => {
    const cursor = createCursor(events, { at: "start" });
    const target = events[10]?.seq ?? 0;
    expect(seekTo(cursor, target).seq).toBe(target);
    expect(seekTo(cursor, target + 0.5).seq).toBe(target);
    expect(seekTo(cursor, 0).seq).toBe(0);
    expect(seekTo(cursor, -5).seq).toBe(0);
    expect(seekTo(cursor, Number.NaN).seq).toBe(0);
    expect(seekTo(cursor, 1e9).seq).toBe(events.at(-1)?.seq);
    expect(appliedEvents(seekTo(cursor, target))).toHaveLength(11);
  });

  it("derives state at every step from the same reducer as a finished replay", () => {
    let cursor = createCursor(events, { at: "start" });
    for (let index = 0; index <= events.length; index += 1) {
      expect(cursorState(cursor)).toEqual(replaySession(events.slice(0, index)));
      cursor = stepForward(cursor);
    }
    expect(cursorState(cursor).status).toBe("completed");
    expect(cursorState(cursor).winnerSeat).not.toBeNull();
  });

  it("going back gives the earlier state again", () => {
    const end = createCursor(events);
    const middle = seekTo(end, events[Math.floor(events.length / 2)]?.seq ?? 0);
    const snapshot = cursorState(middle);
    expect(cursorState(stepBack(stepForward(middle, 5), 5))).toEqual(snapshot);
  });

  it("peeks at the next event", () => {
    expect(peekNext(createCursor(events, { at: "start" }))).toBe(events[0]);
    expect(peekNext(createCursor(events))).toBeNull();
  });
});

describe("live session as an open replay", () => {
  it("builds the same state as a finished replay at every step", () => {
    let live = createLiveCursor();
    expect(isLive(live)).toBe(true);
    for (const [index, event] of events.entries()) {
      live = append(live, event);
      expect(cursorState(live)).toEqual(replaySession(events.slice(0, index + 1)));
      expect(atEnd(live)).toBe(true);
    }
    expect(live.open).toBe(false);
    expect(isLive(live)).toBe(false);
    expect(live.events).toEqual(events);
    expect(cursorState(live)).toEqual(cursorState(createCursor(events)));
  });

  it("stays open while the session runs and closes on session.failed too", () => {
    let live = createLiveCursor();
    for (const event of events.slice(0, 5)) live = append(live, event);
    expect(live.open).toBe(true);
    expect(isLive(live)).toBe(true);
    const failed = { ...(events.at(-1) as (typeof events)[number]), seq: 1000, type: "session.failed" as const };
    expect(append(live, failed).open).toBe(false);
  });

  it("does not drag a cursor that was moved back", () => {
    let live = createLiveCursor();
    for (const event of events.slice(0, 6)) live = append(live, event);
    const back = stepBack(live, 2);
    expect(isLive(back)).toBe(false);
    const next = append(back, events[6] as (typeof events)[number]);
    expect(next.seq).toBe(back.seq);
    expect(next.events).toHaveLength(7);
    expect(isLive(toEnd(next))).toBe(true);
  });

  it("refuses an event whose seq does not rise", () => {
    const live = append(createLiveCursor(), events[0] as (typeof events)[number]);
    expect(() => append(live, events[0] as (typeof events)[number])).toThrow(/seq must rise/);
  });
});

describe("play", () => {
  it("plays from the start to the end, step by step, with recorded pacing", async () => {
    const waits: number[] = [];
    const seen: number[] = [];
    const end = await play(createCursor(events, { at: "start" }), {
      sleep: async (ms) => {
        waits.push(ms);
      },
      onStep: (cursor) => {
        seen.push(cursor.seq);
      },
    });
    expect(atEnd(end)).toBe(true);
    expect(seen).toEqual(events.map((event) => event.seq));
    expect(waits.length).toBeGreaterThan(0);
    expect(Math.max(...waits)).toBeLessThanOrEqual(1500);
    expect(cursorState(end)).toEqual(replaySession(events));
  });

  it("scales waits by speed and caps long gaps", () => {
    const [a, b] = [events[0], events[1]] as [(typeof events)[number], (typeof events)[number]];
    const slow = { ...b, t: a.t + 10_000 };
    expect(gapBefore(null, a)).toBe(0);
    expect(gapBefore(a, slow)).toBe(1500);
    expect(gapBefore(a, slow, { maxGapMs: 4000, speed: 2 })).toBe(4000);
    expect(gapBefore(a, { ...b, t: a.t + 100 }, { speed: 4 })).toBe(25);
    expect(gapBefore(a, { ...b, t: a.t - 5 })).toBe(0);
    expect(gapBefore(a, { ...b, t: a.t + 100 }, { speed: 0 })).toBe(100);
  });

  it("pauses when onStep returns false and can resume", async () => {
    const paused = await play(createCursor(events, { at: "start" }), {
      sleep: instant,
      onStep: (cursor) => appliedCount(cursor) < 4,
    });
    expect(appliedCount(paused)).toBe(4);
    const rest = await play(paused, { sleep: instant });
    expect(atEnd(rest)).toBe(true);
  });

  it("stops on abort, before or during the wait", async () => {
    const controller = new AbortController();
    controller.abort();
    const before = createCursor(events, { at: "start" });
    expect(await play(before, { signal: controller.signal, sleep: instant })).toBe(before);

    const later = new AbortController();
    const stopped = await play(createCursor(events, { at: "start" }), {
      signal: later.signal,
      sleep: async () => later.abort(),
    });
    expect(appliedCount(stopped)).toBe(1);
  });

  it("returns at once from the end", async () => {
    const end = createCursor(events);
    expect(await play(end, { sleep: instant })).toBe(end);
  });
});
