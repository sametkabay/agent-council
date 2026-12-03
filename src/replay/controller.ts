import type { ReplayState } from "@/core/replay";
import type { CouncilEvent, EventPhase, LiveEvent } from "@/core/types";
import { initialStage, reduceStage, type StageState } from "@/hall/stage";
import type { StageDriver } from "@/hall/stageDriver";
import type { Speed } from "@/hall/tokens";
import { clockMs, latencyOf } from "@/inspector/callView";
import { CANCELLED_CALL, nextPhaseSeq, previousPhaseSeq } from "@/inspector/calls";
import {
  append,
  appliedCount,
  atEnd,
  createCursor,
  createLiveCursor,
  cursorState,
  isLive,
  seekTo,
  stepBack,
  stepForward,
  toEnd,
  toStart,
  type ReplayCursor,
} from "./cursor";

/** The single replay speed control: it drives the hall's beats and the pace of automatic steps. */
export type ReplaySpeed = "off" | "1x" | "2x" | "instant";

/** Where `load` puts the cursor: before the first step, on the last, or on the step with this `seq` (the nearest step before it). */
export type ReplayOpening = "start" | "end" | { seq: number };

export const REPLAY_SPEEDS: readonly ReplaySpeed[] = ["off", "1x", "2x", "instant"];

/** Wait between two automatic steps, after the hall finished the beats of the last one (ms). */
export const STEP_WAIT_MS: Record<ReplaySpeed, number> = { off: 400, "1x": 400, "2x": 200, instant: 60 };

/** How often a playing replay re-checks whether the hall is done with the last step (ms). */
export const BUSY_POLL_MS = 50;

export type StageControl = Pick<StageDriver, "push" | "flush" | "restore" | "busy" | "setFloor">;

export interface ControllerOptions {
  stage: StageControl;
  /** Seats and rounds to draw before the log says anything (the setup form, for a live run). */
  count: number;
  rounds: number;
  schedule: (run: () => void, ms: number) => () => void;
}

/**
 * A model call that is running, or has finished but is not in the log yet (the log gets a phase when
 * every seat of it is done). What it has streamed so far; the inspector shows it while the log is
 * behind. Nothing here is stored: the log's `call.completed` is what a session keeps.
 */
export interface LiveStream {
  call: string;
  seat: number | "hakem" | null;
  phase: EventPhase | null;
  round: number | null;
  att: number;
  text: string;
  reasoning: string;
  /** The call has ended (completed or failed). */
  done: boolean;
  /** How it ended, when it did not complete: an error, or a stop (`Cancelled`). A failed call is never "done" to the reader. */
  ended?: "failed" | "cancelled";
  /** `t` of its `call.started`, to time the call from the clock when the event has no `latencyMs`. */
  startT?: number | null;
  /** The measured time once the call has ended; null (or left out) while it runs or when no time was measured. */
  ms?: number | null;
}

export interface ReplaySnapshot {
  /** Every event, trace included, in order. */
  all: readonly CouncilEvent[];
  includeTrace: boolean;
  /** Events that count as steps: `core` ones, or all of them with `includeTrace`. */
  steps: readonly CouncilEvent[];
  cursor: ReplayCursor;
  /** Events up to the cursor, trace included. The inspector and the log read this. */
  applied: readonly CouncilEvent[];
  playing: boolean;
  speed: ReplaySpeed;
  /** Replay of a finished log, or a live session. */
  live: boolean;
  /** At the end of a log that is still being written. */
  atLive: boolean;
  /** Events that arrived while the cursor sat behind the end. */
  behind: number;
  /** 1-based position among steps. */
  position: number;
  total: number;
  /** Calls that are running now (live session only), oldest first. */
  streams: readonly LiveStream[];
  /** Bumps on every change, so a view can tell snapshots apart cheaply. */
  version: number;
}

/** Names one event of a live session without its `seq`, to match a progress event with its log entry. */
function liveKey(event: LiveEvent): string {
  return `${event.type}|${event.round}|${event.seat}|${event.call}|${event.att}`;
}

function stageFloor(speed: ReplaySpeed): Speed {
  return speed === "2x" ? "2x" : speed === "instant" ? "instant" : "1x";
}

/** Events up to and including `seq`. `seq` rises, so a binary search is enough. */
export function eventsUpTo(events: readonly CouncilEvent[], seq: number): readonly CouncilEvent[] {
  let low = 0;
  let high = events.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if ((events[mid] as CouncilEvent).seq <= seq) low = mid + 1;
    else high = mid;
  }
  return events.slice(0, low);
}

function isStep(event: LiveEvent, includeTrace: boolean): boolean {
  return includeTrace || event.cls === "core";
}

/** What the hall shows however the log is filtered: it is the card text growing, not a log row. */
function reachesStage(event: LiveEvent, includeTrace: boolean): boolean {
  return isStep(event, includeTrace) || event.type === "call.delta";
}

/**
 * The replay position and everything that moves with it: one cursor over the event list, the
 * hall's beat queue and the automatic playback. A live session is the same object with an open
 * end. It owns no React state and never calls a model or the network.
 */
export class ReplayController {
  private all: readonly CouncilEvent[] = [];
  private steps: readonly CouncilEvent[] = [];
  private cursor: ReplayCursor = createLiveCursor();
  private includeTrace = false;
  private playing = false;
  private speed: ReplaySpeed = "1x";
  private behind = 0;
  /**
   * Live events that happened but are not in the log yet, oldest first. The hall played them when
   * they happened. A restore erases their effect, so they are played again once the cursor is back
   * at the live end.
   */
  private pending: Array<{ key: string; event: LiveEvent }> = [];
  private streams = new Map<string, LiveStream>();
  private appliedCache: { all: readonly CouncilEvent[]; seq: number; value: readonly CouncilEvent[] } | null = null;
  private version = 0;
  private cancelTimer: (() => void) | null = null;
  private cached: ReplaySnapshot | null = null;
  private readonly listeners = new Set<() => void>();

  private readonly options: ControllerOptions;

  constructor(options: ControllerOptions) {
    this.options = { ...options };
  }

  /** The seats and rounds of the empty table follow the setup form. */
  configure(count: number, rounds: number): void {
    this.options.count = count;
    this.options.rounds = rounds;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Stable between changes, so `useSyncExternalStore` can compare it. */
  getSnapshot = (): ReplaySnapshot => {
    if (this.cached) return this.cached;
    const total = this.steps.length;
    const snapshot: ReplaySnapshot = {
      all: this.all,
      includeTrace: this.includeTrace,
      steps: this.steps,
      cursor: this.cursor,
      applied: this.appliedNow(),
      playing: this.playing,
      speed: this.speed,
      live: this.cursor.open,
      atLive: isLive(this.cursor),
      behind: this.behind,
      position: appliedCount(this.cursor),
      total,
      streams: [...this.streams.values()],
      version: this.version,
    };
    this.cached = snapshot;
    return snapshot;
  };

  /** The events up to the cursor. A stream of pieces changes the snapshot often, not this list. */
  private appliedNow(): readonly CouncilEvent[] {
    const seq = this.cursor.seq;
    if (this.appliedCache?.all === this.all && this.appliedCache.seq === seq) return this.appliedCache.value;
    const value = eventsUpTo(this.all, seq);
    this.appliedCache = { all: this.all, seq, value };
    return value;
  }

  /** The session state at the cursor: the same reducer as a finished session. */
  state(): ReplayState {
    return cursorState(this.cursor);
  }

  private changed(): void {
    this.version += 1;
    this.cached = null;
    for (const listener of this.listeners) listener();
  }

  private stageAt(cursor: ReplayCursor): StageState {
    const created = this.all.find((event) => event.type === "session.created");
    let state = initialStage(this.options.count, this.options.rounds);
    if (created) state = reduceStage(state, created);
    for (const event of cursor.events.slice(0, appliedCount(cursor))) state = reduceStage(state, event);
    return state;
  }

  private sync(previous: ReplayCursor, next: ReplayCursor): void {
    if (previous === next) return;
    const from = appliedCount(previous);
    const to = appliedCount(next);
    if (to === from + 1) {
      // One step forward: the hall plays it. Beats of the step before finish at once, never queue.
      this.options.stage.flush();
      this.options.stage.push(next.events[from] as CouncilEvent);
      if (isLive(next) && !isLive(previous)) this.replayPending();
    } else {
      this.restoreStage(next);
    }
  }

  /** Puts the hall at the cursor. At the live end it also shows what the log has not caught up with. */
  private restoreStage(cursor: ReplayCursor): void {
    this.options.stage.restore(this.stageAt(cursor));
    if (isLive(cursor)) this.replayPending();
  }

  private replayPending(): void {
    for (const { event } of this.pending) {
      if (reachesStage(event, this.includeTrace)) this.options.stage.push(event);
    }
  }

  private move(next: ReplayCursor, userAction: boolean): void {
    const previous = this.cursor;
    if (userAction) this.stopTimer();
    this.cursor = next;
    if (userAction) this.playing = false;
    if (isLive(next)) this.behind = 0;
    this.sync(previous, next);
    this.changed();
  }

  /** Shows a finished log, paused. It opens before the first event unless `at` says where. */
  load(events: readonly CouncilEvent[], options: { at?: ReplayOpening } = {}): void {
    this.stopTimer();
    this.playing = false;
    this.all = events;
    this.steps = events.filter((event) => isStep(event, this.includeTrace));
    const at = options.at ?? "start";
    const opened = createCursor(this.steps, { at: at === "end" ? "end" : "start", open: false });
    this.cursor = typeof at === "object" ? seekTo(opened, at.seq) : opened;
    this.behind = 0;
    this.pending = [];
    this.streams = new Map();
    this.options.stage.restore(this.stageAt(this.cursor));
    this.changed();
  }

  /** Starts an empty live session. Feed it with `pushLive`. */
  startLive(): void {
    this.stopTimer();
    this.playing = false;
    this.all = [];
    this.steps = [];
    this.cursor = createLiveCursor();
    this.behind = 0;
    this.pending = [];
    this.streams = new Map();
    this.options.stage.restore(initialStage(this.options.count, this.options.rounds));
    this.changed();
  }

  /**
   * Goes on with a session that stopped: its log is shown as it was and the end is open again, so the
   * events of the resumed run (`session.resumed` first) follow it like any live event.
   */
  resumeLive(events: readonly CouncilEvent[]): void {
    this.stopTimer();
    this.playing = false;
    this.all = events;
    this.steps = events.filter((event) => isStep(event, this.includeTrace));
    this.cursor = createCursor(this.steps, { at: "end", open: true });
    this.behind = 0;
    this.pending = [];
    this.streams = new Map();
    this.options.stage.restore(this.stageAt(this.cursor));
    this.changed();
  }

  /**
   * An event that just happened but is not in the log yet (the engine writes parallel seats to the
   * log together, once all of them are done). The hall plays it now, so a seat that finished shows
   * as finished while the others still work. The log and the cursor do not see it: the same event
   * arrives later through `pushLive`, which then leaves the hall alone.
   */
  pushProgress(event: LiveEvent): void {
    if (!this.cursor.open) return;
    this.pending.push({ key: liveKey(event), event });
    // A cursor that was stepped back keeps its place; the event is shown when it returns to the end.
    if (isLive(this.cursor) && reachesStage(event, this.includeTrace)) this.options.stage.push(event);
    if (this.track(event)) this.changed();
  }

  /** Keeps the running calls up to date from what happens now. Returns true when a stream changed. */
  private track(event: LiveEvent): boolean {
    const call = event.call;
    if (call === null) return false;
    const known = this.streams.get(call);
    switch (event.type) {
      case "call.started":
        this.streams.set(call, {
          call,
          seat: event.seat,
          phase: event.phase,
          round: event.round,
          att: event.att ?? 1,
          text: "",
          reasoning: "",
          done: false,
          startT: event.t,
          ms: null,
        });
        return true;
      case "call.delta": {
        if (!known) return false;
        const text = typeof event.data.text === "string" ? event.data.text : "";
        const reasoning = typeof event.data.reasoning === "string" ? event.data.reasoning : "";
        this.streams.set(call, { ...known, text: known.text + text, reasoning: known.reasoning + reasoning });
        return true;
      }
      case "call.completed":
      case "call.failed": {
        if (!known) return false;
        // The same time the log gives the call: its measured latency, else the clock from its start. Never a zero.
        const ms = latencyOf(event) ?? clockMs(known.startT ?? undefined, event.t);
        if (event.type === "call.completed") {
          this.streams.set(call, { ...known, done: true, ms });
          return true;
        }
        const message = typeof event.data.message === "string" ? event.data.message.trim() : "";
        this.streams.set(call, { ...known, done: true, ms, ended: CANCELLED_CALL.test(message) ? "cancelled" : "failed" });
        return true;
      }
      default:
        return false;
    }
  }

  /**
   * The next live event. A cursor at the end follows it and the hall plays it; a cursor that was
   * stepped back stays where it is and only counts what it misses.
   */
  pushLive(event: CouncilEvent): void {
    const following = isLive(this.cursor);
    const key = liveKey(event);
    const index = this.pending.findIndex((item) => item.key === key);
    const already = index >= 0;
    if (already) this.pending.splice(index, 1);
    // The log has the call now: the inspector reads it from there.
    if ((event.type === "call.completed" || event.type === "call.failed") && event.call !== null) this.streams.delete(event.call);
    this.all = [...this.all, event];
    if (!isStep(event, this.includeTrace)) {
      this.changed();
      return;
    }
    this.steps = [...this.steps, event];
    this.cursor = append(this.cursor, event);
    if (following) {
      // The hall already played it when it happened.
      if (!already) this.options.stage.push(event);
    } else {
      this.behind += 1;
    }
    this.changed();
  }

  stepForward(): void {
    this.move(stepForward(this.cursor), true);
  }

  stepBack(): void {
    this.move(stepBack(this.cursor), true);
  }

  toStart(): void {
    this.move(toStart(this.cursor), true);
  }

  /** `End`: the last step of a replay, "back to live" for a session still being written. */
  toEnd(): void {
    this.move(toEnd(this.cursor), true);
  }

  seek(seq: number): void {
    this.move(seekTo(this.cursor, seq), true);
  }

  nextPhase(): void {
    const target = nextPhaseSeq(this.steps, this.cursor.seq);
    this.move(target === null ? toEnd(this.cursor) : seekTo(this.cursor, target), true);
  }

  previousPhase(): void {
    this.move(seekTo(this.cursor, previousPhaseSeq(this.steps, this.cursor.seq)), true);
  }

  setSpeed(speed: ReplaySpeed): void {
    this.speed = speed;
    this.options.stage.setFloor(stageFloor(speed));
    this.changed();
  }

  setIncludeTrace(include: boolean): void {
    if (include === this.includeTrace) return;
    this.includeTrace = include;
    this.steps = this.all.filter((event) => isStep(event, include));
    const seq = this.cursor.seq;
    this.cursor = seekTo({ events: this.steps, seq, open: this.cursor.open }, seq);
    this.restoreStage(this.cursor);
    this.changed();
  }

  play(): void {
    if (this.playing) return;
    if (atEnd(this.cursor) && !this.cursor.open) this.move(toStart(this.cursor), false);
    if (atEnd(this.cursor)) return;
    this.playing = true;
    this.changed();
    this.advance();
  }

  pause(): void {
    if (!this.playing) return;
    this.stopTimer();
    this.playing = false;
    this.changed();
  }

  togglePlay(): void {
    if (this.playing) this.pause();
    else this.play();
  }

  /** Stops the timer. Listeners stay: React may mount the screen again (StrictMode). */
  dispose(): void {
    this.stopTimer();
    this.playing = false;
  }

  private stopTimer(): void {
    this.cancelTimer?.();
    this.cancelTimer = null;
  }

  private advance(): void {
    this.cancelTimer = null;
    if (!this.playing) return;
    if (this.options.stage.busy()) {
      this.cancelTimer = this.options.schedule(() => this.advance(), BUSY_POLL_MS);
      return;
    }
    // "Instant" has no beats to wait for: jump to the last step in one move.
    this.move(this.speed === "instant" ? toEnd(this.cursor) : stepForward(this.cursor), false);
    if (atEnd(this.cursor)) {
      this.playing = false;
      this.changed();
      return;
    }
    this.cancelTimer = this.options.schedule(() => this.advance(), STEP_WAIT_MS[this.speed]);
  }
}
