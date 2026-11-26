import { useCallback, useEffect, useMemo, useState } from "react";
import type { CouncilEvent } from "@/core/types";
import { ARC_BELOW_PX, type HallLayout } from "./geometry";
import { initialStage, type StageState } from "./stage";
import { createStageDriver, type StageView } from "./stageDriver";
import type { Speed } from "./tokens";

export interface UseStage {
  view: StageView;
  reduced: boolean;
  push: (event: CouncilEvent) => void;
  skip: () => void;
  reset: (count: number, rounds?: number) => void;
  /** Plays what is queued at once and keeps the speed. A replay step uses it. */
  flush: () => void;
  /** Shows a state with no beats: backward steps and jumps. */
  restore: (state: StageState) => void;
  /** A beat is playing or waiting. */
  busy: () => boolean;
  /** The speed never drops below this. */
  setFloor: (floor: Speed) => void;
  /** Replay speed "off": nothing moves, things fade in place, as with `prefers-reduced-motion`. */
  setMotionOff: (off: boolean) => void;
  /** True once the session ended and the hall played everything it drew. */
  settled: boolean;
}

/** Replay speed "off", read by the driver at every beat. */
class MotionFlag {
  private off = false;
  isOff(): boolean {
    return this.off;
  }
  set(off: boolean): void {
    this.off = off;
  }
}

/** Follows `prefers-reduced-motion` without pulling the animation library into the app shell. */
export function usePrefersReducedMotion(): boolean {
  const query = "(prefers-reduced-motion: reduce)";
  const [reduced, setReduced] = useState(() => globalThis.matchMedia?.(query).matches ?? false);
  useEffect(() => {
    const media = globalThis.matchMedia?.(query);
    if (!media) return;
    const update = () => setReduced(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return reduced;
}

/** Owns the beat queue. The engine pushes events; the hall plays them at its own pace. */
export function useStage(count: number, rounds?: number): UseStage {
  const osReduced = usePrefersReducedMotion();
  const [motionOff, setMotionOffState] = useState(false);
  const motion = useMemo(() => new MotionFlag(), []);
  const reduced = osReduced || motionOff;
  const [view, setView] = useState<StageView>(() => ({ state: initialStage(count, rounds), speed: "1x" }));
  const [settled, setSettled] = useState(false);
  const driver = useMemo(
    () =>
      createStageDriver({
        count,
        ...(rounds === undefined ? {} : { rounds }),
        reduced: () => motion.isOff() || (globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false),
        now: () => performance.now(),
        schedule: (run, ms) => {
          const id = setTimeout(run, ms);
          return () => clearTimeout(id);
        },
        onView: setView,
        onSettled: () => setSettled(true),
      }),
    // The driver is created once; `reset` changes the seat count.
    // oxlint-disable-next-line react/exhaustive-deps
    [],
  );
  useEffect(() => () => driver.dispose(), [driver]);

  const push = useCallback((event: CouncilEvent) => driver.push(event), [driver]);
  const skip = useCallback(() => driver.skip(), [driver]);
  const reset = useCallback(
    (nextCount: number, nextRounds?: number) => {
      setSettled(false);
      driver.reset(nextCount, nextRounds);
    },
    [driver, setSettled],
  );
  const flush = useCallback(() => driver.flush(), [driver]);
  const restore = useCallback((state: StageState) => driver.restore(state), [driver]);
  const busy = useCallback(() => driver.busy(), [driver]);
  const setFloor = useCallback((floor: Speed) => driver.setFloor(floor), [driver]);
  const setMotionOff = useCallback((off: boolean) => {
    motion.set(off);
    setMotionOffState(off);
  }, [motion]);
  return { view, reduced, push, skip, reset, flush, restore, busy, setFloor, setMotionOff, settled };
}

/** The wide table from 640 px up, the half-arc below (design note §1). */
export function useHallLayout(): HallLayout {
  const query = `(max-width: ${ARC_BELOW_PX - 1}px)`;
  const [arc, setArc] = useState(() => globalThis.matchMedia?.(query).matches ?? false);
  useEffect(() => {
    const media = globalThis.matchMedia?.(query);
    if (!media) return;
    const update = () => setArc(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [query]);
  return arc ? "arc" : "wide";
}
