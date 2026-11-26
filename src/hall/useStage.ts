import { useCallback, useEffect, useMemo, useState } from "react";
import type { CouncilEvent } from "@/core/types";
import { ARC_BELOW_PX, type HallLayout } from "./geometry";
import { initialStage } from "./stage";
import { createStageDriver, type StageView } from "./stageDriver";

export interface UseStage {
  view: StageView;
  reduced: boolean;
  push: (event: CouncilEvent) => void;
  skip: () => void;
  reset: (count: number, rounds?: number) => void;
  /** True once the session ended and the hall played everything it drew. */
  settled: boolean;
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
  const reduced = usePrefersReducedMotion();
  const [view, setView] = useState<StageView>(() => ({ state: initialStage(count, rounds), speed: "1x" }));
  const [settled, setSettled] = useState(false);
  const driver = useMemo(
    () =>
      createStageDriver({
        count,
        ...(rounds === undefined ? {} : { rounds }),
        reduced: () => globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false,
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
  return { view, reduced, push, skip, reset, settled };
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
