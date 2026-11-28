import { useCallback, useEffect, useRef, useState } from "react";

/** How long a success shows: the icon becomes a check and the status line says so (ui-ux-v2 §8.3). */
export const FLASH_MS = 1200;

/**
 * A success flag that turns itself off after `ms`. `flash()` turns it on and restarts the clock;
 * the timer is cleared on unmount so nothing fires into a gone component. There is no animation:
 * the icon swaps at once, so reduced motion needs no special case.
 */
export function useFlash(ms: number = FLASH_MS): [active: boolean, flash: () => void] {
  const [active, setActive] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );

  const flash = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    setActive(true);
    timer.current = setTimeout(() => {
      timer.current = null;
      setActive(false);
    }, ms);
  }, [ms]);

  return [active, flash];
}
