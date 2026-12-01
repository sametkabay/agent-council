import { useEffect, useState } from "react";
import type { SlowWait } from "./stage";

/** How often the slow seat's count moves on the status line. */
const TICK_MS = 1000;

/**
 * How long the seat the others are waiting for has been the only one open, in ms (ui-ux-v4 §4.1), or `null`
 * when no seat is alone. It ticks once a second while one is, and only in a live session: a replay has no
 * waiting to show. The threshold (`SLOW_SEAT_MS`) is the caller's to apply.
 */
export function useSlowWait(slow: SlowWait | null, live: boolean): number | null {
  const since = slow?.since ?? null;
  const active = live && since !== null;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, [active, since]);
  return active && since !== null ? Math.max(0, now - since) : null;
}
