import { replaySession, type ReplayState } from "@/core/replay";
import type { CouncilEvent } from "@/core/types";

/**
 * A position in an event list. `seq` is the only coordinate: the cursor has applied every event
 * up to and including `seq`. State is never stored; it is derived from the applied events by
 * `replaySession`, the same reducer a live session uses.
 *
 * A live session is a replay whose end is still open (`open`): events keep arriving, and a
 * cursor that sits at the end follows them.
 */
export interface ReplayCursor {
  readonly events: readonly CouncilEvent[];
  /** `seq` of the last applied event. 0 means nothing is applied yet. */
  readonly seq: number;
  /** The log can still grow. It closes with `session.completed` or `session.failed`. */
  readonly open: boolean;
}

export interface CursorOptions {
  /** Start at the end of the log (default) or before the first event. */
  at?: "start" | "end";
  open?: boolean;
}

export function createCursor(events: readonly CouncilEvent[], options: CursorOptions = {}): ReplayCursor {
  const end = events.at(-1)?.seq ?? 0;
  return { events, seq: options.at === "start" ? 0 : end, open: options.open === true };
}

/** An empty live session. Feed it with `append`. */
export function createLiveCursor(): ReplayCursor {
  return { events: [], seq: 0, open: true };
}

function lastSeq(cursor: ReplayCursor): number {
  return cursor.events.at(-1)?.seq ?? 0;
}

/** How many events are applied at this position. */
export function appliedCount(cursor: ReplayCursor): number {
  // `seq` rises strictly, so a binary search finds the first event after the cursor.
  let low = 0;
  let high = cursor.events.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if ((cursor.events[mid] as CouncilEvent).seq <= cursor.seq) low = mid + 1;
    else high = mid;
  }
  return low;
}

export function atStart(cursor: ReplayCursor): boolean {
  return appliedCount(cursor) === 0;
}

export function atEnd(cursor: ReplayCursor): boolean {
  return cursor.seq >= lastSeq(cursor);
}

/** At the end of a log that is still being written. */
export function isLive(cursor: ReplayCursor): boolean {
  return cursor.open && atEnd(cursor);
}

/** The events applied so far. */
export function appliedEvents(cursor: ReplayCursor): readonly CouncilEvent[] {
  return cursor.events.slice(0, appliedCount(cursor));
}

/** Session state at the cursor. The same reducer as the live session; no second code path. */
export function cursorState(cursor: ReplayCursor): ReplayState {
  return replaySession(appliedEvents(cursor));
}

/** The next event the cursor would apply, or null at the end. */
export function peekNext(cursor: ReplayCursor): CouncilEvent | null {
  return cursor.events[appliedCount(cursor)] ?? null;
}

function withSeq(cursor: ReplayCursor, seq: number): ReplayCursor {
  return seq === cursor.seq ? cursor : { ...cursor, seq };
}

/** Moves to the last event whose `seq` is at most `seq`. Out-of-range values clamp. */
export function seekTo(cursor: ReplayCursor, seq: number): ReplayCursor {
  if (!Number.isFinite(seq) || seq <= 0) return withSeq(cursor, 0);
  const landed = appliedCount({ ...cursor, seq });
  return withSeq(cursor, landed === 0 ? 0 : (cursor.events[landed - 1] as CouncilEvent).seq);
}

export function stepForward(cursor: ReplayCursor, count = 1): ReplayCursor {
  const index = Math.min(cursor.events.length, appliedCount(cursor) + Math.max(0, Math.floor(count)));
  return withSeq(cursor, index === 0 ? 0 : (cursor.events[index - 1] as CouncilEvent).seq);
}

export function stepBack(cursor: ReplayCursor, count = 1): ReplayCursor {
  const index = Math.max(0, appliedCount(cursor) - Math.max(0, Math.floor(count)));
  return withSeq(cursor, index === 0 ? 0 : (cursor.events[index - 1] as CouncilEvent).seq);
}

export function toStart(cursor: ReplayCursor): ReplayCursor {
  return withSeq(cursor, 0);
}

export function toEnd(cursor: ReplayCursor): ReplayCursor {
  return withSeq(cursor, lastSeq(cursor));
}

/**
 * Adds the next live event. `seq` must rise. A cursor that was at the end follows the new event.
 * `session.completed` and `session.failed` close the log.
 */
export function append(cursor: ReplayCursor, event: CouncilEvent): ReplayCursor {
  if (event.seq <= lastSeq(cursor)) throw new Error("seq must rise");
  const following = atEnd(cursor);
  const closes = event.type === "session.completed" || event.type === "session.failed";
  return {
    events: [...cursor.events, event],
    seq: following ? event.seq : cursor.seq,
    open: cursor.open && !closes,
  };
}

export interface PlayOptions {
  /** 1 plays at recorded speed, 2 twice as fast. Default 1. */
  speed?: number;
  /** No wait between two events is longer than this (ms). Default 1500. */
  maxGapMs?: number;
  signal?: AbortSignal;
  /** Tests pass an instant sleep. */
  sleep?: (ms: number) => Promise<void>;
  /** Called after each step with the new cursor. Return `false` to pause. */
  onStep?: (cursor: ReplayCursor) => boolean | void;
}

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Time to wait before `next`, from the recorded monotonic clock `t`. */
export function gapBefore(previous: CouncilEvent | null, next: CouncilEvent, options: PlayOptions = {}): number {
  const speed = options.speed !== undefined && options.speed > 0 ? options.speed : 1;
  const cap = options.maxGapMs ?? 1500;
  if (!previous) return 0;
  return Math.min(cap, Math.max(0, (next.t - previous.t) / speed));
}

/**
 * Plays forward from the cursor until the end, a pause (`onStep` returns false) or an abort.
 * It paces steps with the recorded `t` and never calls a model or the network.
 */
export async function play(start: ReplayCursor, options: PlayOptions = {}): Promise<ReplayCursor> {
  const sleep = options.sleep ?? realSleep;
  let cursor = start;
  for (;;) {
    if (options.signal?.aborted) return cursor;
    const next = peekNext(cursor);
    if (!next) return cursor;
    const previous = cursor.events[appliedCount(cursor) - 1] ?? null;
    const wait = gapBefore(previous, next, options);
    if (wait > 0) await sleep(wait);
    if (options.signal?.aborted) return cursor;
    cursor = stepForward(cursor);
    if (options.onStep?.(cursor) === false) return cursor;
  }
}
