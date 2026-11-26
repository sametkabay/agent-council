import { useEffect, useMemo, useSyncExternalStore } from "react";
import type { UseStage } from "@/hall/useStage";
import { ReplayController, type ReplaySnapshot, type ReplaySpeed } from "./controller";

/**
 * One controller per screen, wired to the hall's beat queue. Count and rounds are what the empty
 * table shows before a log says otherwise. The speed picks the hall's floor and, for "off", turns
 * motion off like `prefers-reduced-motion`.
 */
export function useReplay(stage: UseStage, count: number, rounds: number): { controller: ReplayController; snapshot: ReplaySnapshot } {
  const { push, flush, restore, busy, setFloor, setMotionOff } = stage;
  const controller = useMemo(
    () =>
      new ReplayController({
        stage: { push, flush, restore, busy, setFloor },
        count,
        rounds,
        schedule: (run, ms) => {
          const id = setTimeout(run, ms);
          return () => clearTimeout(id);
        },
      }),
    // One controller for the life of the screen; `configure` follows the setup form.
    // oxlint-disable-next-line react/exhaustive-deps
    [],
  );
  useEffect(() => controller.configure(count, rounds), [controller, count, rounds]);
  useEffect(() => () => controller.dispose(), [controller]);
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  useEffect(() => setMotionOff(snapshot.speed === "off"), [snapshot.speed, setMotionOff]);
  return { controller, snapshot };
}

export type { ReplaySpeed };
