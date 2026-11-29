import { useMediaQuery } from "@/ui/useMediaQuery";

/**
 * How the seats are laid out (ui-ux-v3 §3.3, §5.1): "ring" is the table with the seats around it
 * (from 1024 px), "grid" is two columns under a strip (640–1023 px), "stack" is the phone's list.
 */
export type StageMode = "ring" | "grid" | "stack";

export const STACK_BELOW_PX = 640;
export const RING_FROM_PX = 1024;

export function stageModeForWidth(widthPx: number): StageMode {
  if (widthPx < STACK_BELOW_PX) return "stack";
  return widthPx < RING_FROM_PX ? "grid" : "ring";
}

export function useStageMode(): StageMode {
  const stack = useMediaQuery(`(max-width: ${STACK_BELOW_PX - 1}px)`);
  const grid = useMediaQuery(`(max-width: ${RING_FROM_PX - 1}px)`);
  return stack ? "stack" : grid ? "grid" : "ring";
}
