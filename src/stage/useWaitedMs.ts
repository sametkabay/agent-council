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
  private now = 0;
  private timer: ReturnType<typeof setInterval> | undefined;
  private readonly listeners = new Set<() => void>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getNow = (): number => this.now;

  waited(seat: number): number {
    const since = this.since[seat];
    return since === null || since === undefined ? 0 : Math.max(0, this.now - since);
  }

  /** A seat that starts waiting is stamped; one that stops is forgotten. */
  sync(waiting: readonly boolean[]): void {
    const now = Date.now();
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
  const [clock] = useState(() => new WaitClock());
  useEffect(() => {
    clock.sync(key.split("").map((flag) => flag === "1"));
  }, [clock, key]);
  useEffect(() => () => clock.dispose(), [clock]);
  useSyncExternalStore(clock.subscribe, clock.getNow, clock.getNow);
  return waiting.map((on, seat) => (on ? clock.waited(seat) : 0));
}
