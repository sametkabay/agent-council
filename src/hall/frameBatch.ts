import type { LiveEvent } from "@/core/types";

/** Runs `run` before the next paint. Returns a cancel. */
export type FrameScheduler = (run: () => void) => () => void;

export const nextFrame: FrameScheduler = (run) => {
  if (typeof requestAnimationFrame === "function") {
    const id = requestAnimationFrame(() => run());
    return () => cancelAnimationFrame(id);
  }
  const id = setTimeout(run, 16);
  return () => clearTimeout(id);
};

export interface FrameBatch {
  /** A `call.delta` waits for the next frame; any other event first delivers the waiting pieces, then itself. */
  push(event: LiveEvent): void;
  /** Delivers what is waiting now (before a log event, at the end of a run). */
  flush(): void;
  /** Drops what is waiting and the scheduled frame. */
  dispose(): void;
}

/**
 * Streamed pieces of every running call, delivered once per frame instead of once each, so the
 * hall renders at most once a frame while several seats stream. Order is kept: pieces are
 * delivered in arrival order, and always before the next event that is not a piece.
 */
export function createFrameBatch(deliver: (event: LiveEvent) => void, frame: FrameScheduler = nextFrame): FrameBatch {
  let waiting: LiveEvent[] = [];
  let cancel: (() => void) | null = null;

  const flush = () => {
    cancel?.();
    cancel = null;
    const out = waiting;
    waiting = [];
    for (const event of out) deliver(event);
  };

  return {
    push(event) {
      if (event.type !== "call.delta") {
        flush();
        deliver(event);
        return;
      }
      waiting.push(event);
      if (cancel === null) cancel = frame(flush);
    },
    flush,
    dispose() {
      cancel?.();
      cancel = null;
      waiting = [];
    },
  };
}
