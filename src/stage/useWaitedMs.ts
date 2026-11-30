import { useEffect, useState, useSyncExternalStore } from "react";
import type { StageState } from "@/hall/stage";
import { hasTokens } from "./liveView";

/** How often the "Still thinking · 45 s" count moves. */
const TICK_MS = 1000;

/**
 * The wall clock behind the waits: when each seat started waiting, and "now", which moves once a
 * second while any seat waits. It is an external store, read with `useSyncExternalStore`, so the
 * component never reads the clock while it renders.
 */
class WaitClock {
  private since: (number | null)[] = [];
  private epoch = "";
  private now = 0;
  /** What `useSyncExternalStore` compares: every change counts, even one that lands on the same millisecond. */
  private version = 0;
  private timer: ReturnType<typeof setInterval> | undefined;
  private readonly listeners = new Set<() => void>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getVersion = (): number => this.version;

  waited(seat: number): number {
    const since = this.since[seat];
    return since === null || since === undefined ? 0 : Math.max(0, this.now - since);
  }

  /**
   * A seat that starts waiting is stamped; one that stops is forgotten. A new `epoch` (another phase or
   * round) forgets every stamp first: a revision call waits from its own start, even when the seat never
   * left "waiting" in between (AGE-208).
   */
  sync(waiting: readonly boolean[], epoch = ""): void {
    const now = Date.now();
    if (epoch !== this.epoch) this.since = [];
    this.epoch = epoch;
    this.since = waiting.map((on, seat) => (on ? (this.since[seat] ?? now) : null));
    this.now = now;
    const any = waiting.some(Boolean);
    if (any && this.timer === undefined) {
      this.timer = setInterval(() => {
        this.now = Date.now();
        this.emit();
      }, TICK_MS);
    } else if (!any && this.timer !== undefined) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
    this.emit();
  }

  dispose(): void {
    if (this.timer !== undefined) clearInterval(this.timer);
    this.timer = undefined;
  }

  private emit(): void {
    this.version += 1;
    for (const listener of this.listeners) listener();
  }
}

/**
 * How long each seat's call has been waiting for its first token, in ms (0 when it is not waiting).
 * It only runs in a live session and only ticks while some seat waits, once a second. A replay has
 * no real waiting to show.
 */
export function useWaitedMs(state: StageState, live: boolean): number[] {
  const waiting = state.seats.map((seat) => live && seat.status === "writing" && !seat.failed && !hasTokens(seat));
  const key = waiting.map((on) => (on ? "1" : "0")).join("");
  // A call starts in a phase of a round; the same seat waiting again in another one is a new wait.
  const epoch = `${state.round}:${state.phase}`;
  const [clock] = useState(() => new WaitClock());
  useEffect(() => {
    clock.sync(key.split("").map((flag) => flag === "1"), epoch);
  }, [clock, key, epoch]);
  useEffect(() => () => clock.dispose(), [clock]);
  useSyncExternalStore(clock.subscribe, clock.getVersion, clock.getVersion);
  return waiting.map((on, seat) => (on ? clock.waited(seat) : 0));
}
