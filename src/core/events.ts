import type {
  CouncilEvent,
  EventClass,
  EventLevel,
  EventPhase,
  EventType,
  LiveEvent,
} from "./types.ts";

/** Trace events are not needed for replay. They never leave memory unless asked for. */
const TRACE_TYPES: ReadonlySet<EventType> = new Set(["call.delta", "call.raw", "call.stderr"]);

export function classOf(type: EventType): EventClass {
  return TRACE_TYPES.has(type) ? "trace" : "core";
}

const DEFAULT_LEVEL: Partial<Record<EventType, EventLevel>> = {
  "session.failed": "error",
  "call.failed": "error",
  "call.retry": "warn",
  "parse.failed": "warn",
  "parse.repair": "warn",
  "referee.summary.failed": "warn",
  "call.delta": "debug",
  "call.raw": "debug",
  "call.stderr": "debug",
};

export function levelOf(type: EventType): EventLevel {
  return DEFAULT_LEVEL[type] ?? "info";
}

/** An event before it has a position in the log. `parent` indexes the same buffer. */
export interface Draft {
  type: EventType;
  round: number | null;
  phase: EventPhase | null;
  seat: number | "hakem" | null;
  call?: string;
  att?: number;
  parent?: number;
  data: Record<string, unknown>;
  /** When the event happened, if that is earlier than when it is appended (parallel seats). */
  at?: Stamp;
}

/** The two clocks of one event. */
export interface Stamp {
  ts: number;
  t: number;
}

export interface Clock {
  /** Wall clock, epoch ms. */
  now: () => number;
  /** Monotonic ms. Only differences matter. */
  monotonic: () => number;
}

const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** 26-char ULID: 48-bit time, 80-bit randomness. */
export function createUlid(time: number, random: Uint8Array): string {
  let stamp = Math.max(0, Math.floor(time));
  let head = "";
  for (let index = 0; index < 10; index += 1) {
    head = (CROCKFORD[stamp % 32] ?? "0") + head;
    stamp = Math.floor(stamp / 32);
  }
  let tail = "";
  for (let index = 0; index < 16; index += 1) {
    tail += CROCKFORD[(random[index] ?? 0) % 32] ?? "0";
  }
  return head + tail;
}

export function newSessionId(now: number): string {
  return createUlid(now, globalThis.crypto.getRandomValues(new Uint8Array(16)));
}

/** Assigns `seq`, `ts`, `t`, `cls` and `lvl`. `seq` starts at 1 and never skips. */
export class EventLog {
  readonly events: CouncilEvent[] = [];
  private readonly sid: string;
  private readonly clock: Clock;
  private readonly origin: number;
  private readonly listener: ((event: CouncilEvent) => void) | undefined;
  /** `t` of the last event a resumed log already had: the new clock starts there, so `t` never goes back. */
  private readonly tBase: number;
  private lastSeq: number;

  /**
   * `prior` is a log that is being continued: its events stay, `seq` goes on after its last one and
   * `t` goes on after its last `t`. The listener is not told about them again.
   */
  constructor(sid: string, clock: Clock, listener?: (event: CouncilEvent) => void, prior: readonly CouncilEvent[] = []) {
    this.sid = sid;
    this.clock = clock;
    this.listener = listener;
    this.origin = clock.monotonic();
    this.events.push(...prior);
    const last = prior.at(-1);
    this.lastSeq = last?.seq ?? 0;
    this.tBase = last?.t ?? 0;
  }

  /** Reads both clocks now. A draft carries it so `ts` and `t` say when the event happened, not when it was flushed. */
  stamp(): Stamp {
    return { ts: this.clock.now(), t: this.tBase + Math.max(0, Math.round(this.clock.monotonic() - this.origin)) };
  }

  /** The event a draft will become, minus its position in the log. */
  preview(draft: Draft): LiveEvent {
    const at = draft.at ?? this.stamp();
    return {
      v: 1,
      sid: this.sid,
      ts: at.ts,
      t: at.t,
      type: draft.type,
      cls: classOf(draft.type),
      lvl: levelOf(draft.type),
      round: draft.round,
      phase: draft.phase,
      seat: draft.seat,
      call: draft.call ?? null,
      att: draft.att ?? null,
      data: draft.data,
    };
  }

  /** Appends a buffer in order. Returns the `seq` of each draft. */
  append(drafts: readonly Draft[]): number[] {
    const seqs: number[] = [];
    for (const draft of drafts) {
      const seq = this.lastSeq + 1;
      this.lastSeq = seq;
      seqs.push(seq);
      const parent = draft.parent === undefined ? undefined : seqs[draft.parent];
      const at = draft.at ?? this.stamp();
      const live = this.preview({ ...draft, at });
      // Same key order as ever: stored recordings are diffed as text.
      const event: CouncilEvent = {
        v: 1,
        sid: this.sid,
        seq,
        ts: live.ts,
        t: live.t,
        type: live.type,
        cls: live.cls,
        lvl: live.lvl,
        round: live.round,
        phase: live.phase,
        seat: live.seat,
        call: live.call,
        att: live.att,
        parent: parent ?? null,
        data: live.data,
      };
      this.events.push(event);
      this.listener?.(event);
    }
    return seqs;
  }
}
