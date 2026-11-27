import type { CouncilEvent } from "@/core/types";
import { holdMs, pendingBeats, takeGroup } from "./beats";
import { initialStage, reduceStage, type StageState } from "./stage";
import { CALM_MS, slower, speedFor, speedRank, type Speed } from "./tokens";

export interface StageView {
  state: StageState;
  speed: Speed;
}

export interface DriverOptions {
  count: number;
  rounds?: number;
  /** Read at every step, so a change of the OS setting applies at the next beat. */
  reduced: () => boolean;
  now: () => number;
  /** Runs `run` after `ms`. Returns a cancel function. */
  schedule: (run: () => void, ms: number) => () => void;
  onView: (view: StageView) => void;
  /** Called once the session ended and everything it drew has played. */
  onSettled?: () => void;
  /** Multiplier on every hold (`PACE`). Defaults to 1. */
  pace?: number;
}

export interface StageDriver {
  push(event: CouncilEvent): void;
  /** Plays everything that is queued at once. */
  skip(): void;
  /** Starts over with `count` empty seats. */
  reset(count: number, rounds?: number): void;
  /** Plays everything that is queued at once but keeps the current speed (a replay step must not queue up). */
  flush(): void;
  /** Drops the queue and shows `next` at once, with no beats. Backward steps and jumps use it. */
  restore(next: StageState): void;
  /** The speed never drops below `floor` (replay speed 2× / instant). `1x` is no floor. */
  setFloor(floor: Speed): void;
  /** Stretches the holds of the beats that follow (`PACE.live` for a live session, 1 for a replay). */
  setPace(pace: number): void;
  /** A beat is playing or waiting. */
  busy(): boolean;
  view(): StageView;
  pending(): number;
  dispose(): void;
}

/**
 * Plays events at the stage's pace, not the engine's. The engine never waits for this queue.
 * More than 3 pending beats double the speed, more than 8 skip animation; the speed steps back
 * down once the queue stays almost empty for `CALM_MS`. Live runs and replays use the same driver.
 */
export function createStageDriver(options: DriverOptions): StageDriver {
  let state = initialStage(options.count, options.rounds);
  let speed: Speed = "1x";
  let queue: CouncilEvent[] = [];
  let cancel: (() => void) | null = null;
  let calmSince: number | null = null;
  let settled = false;
  let floor: Speed = "1x";
  let pace = options.pace ?? 1;

  const alive = () => state.seats.filter((seat) => !seat.failed).length;

  const publish = () => options.onView({ state, speed });

  const adjustSpeed = () => {
    const pending = pendingBeats(queue, alive());
    const target = speedRank(speedFor(pending)) >= speedRank(floor) ? speedFor(pending) : floor;
    if (speedRank(target) > speedRank(speed)) {
      speed = target;
      calmSince = null;
    } else if (speedRank(target) < speedRank(speed)) {
      if (pending <= 1) {
        const now = options.now();
        if (calmSince === null) calmSince = now;
        else if (now - calmSince >= CALM_MS) {
          const next = slower(speed);
          speed = speedRank(next) < speedRank(floor) ? floor : next;
          calmSince = null;
        }
      } else {
        calmSince = null;
      }
    } else {
      calmSince = null;
    }
  };

  const finish = () => {
    if (settled || state.status === "idle" || state.status === "running") return;
    settled = true;
    options.onSettled?.();
  };

  const pump = () => {
    cancel = null;
    for (;;) {
      const taken = takeGroup(queue, alive());
      if (taken === null) {
        publish();
        finish();
        return;
      }
      // The beat about to play counts: it is waiting too.
      adjustSpeed();
      queue = queue.slice(taken.used);
      for (const event of taken.group.events) {
        if (event.type === "session.created") settled = false;
        state = reduceStage(state, event);
      }
      publish();
      const hold = holdMs(taken.group.beat, speed, options.reduced(), pace);
      if (hold > 0) {
        cancel = options.schedule(pump, hold);
        return;
      }
    }
  };

  return {
    push(event) {
      queue.push(event);
      if (cancel === null) pump();
    },
    skip() {
      cancel?.();
      cancel = null;
      for (const event of queue) state = reduceStage(state, event);
      queue = [];
      speed = "instant";
      publish();
      finish();
    },
    flush() {
      cancel?.();
      cancel = null;
      for (const event of queue) state = reduceStage(state, event);
      queue = [];
      publish();
    },
    restore(next) {
      cancel?.();
      cancel = null;
      queue = [];
      calmSince = null;
      settled = false;
      speed = floor;
      state = next;
      publish();
      finish();
    },
    setFloor(next) {
      floor = next;
      if (speedRank(speed) < speedRank(floor)) speed = floor;
    },
    setPace(next) {
      pace = next;
    },
    busy: () => cancel !== null || queue.length > 0,
    reset(count, rounds) {
      cancel?.();
      cancel = null;
      queue = [];
      speed = floor;
      calmSince = null;
      settled = false;
      state = initialStage(count, rounds);
      publish();
    },
    view: () => ({ state, speed }),
    pending: () => pendingBeats(queue, alive()),
    /** Stops the pending timer. The driver stays usable (React StrictMode mounts twice). */
    dispose() {
      cancel?.();
      cancel = null;
    },
  };
}
