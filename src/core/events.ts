import type {
  CouncilEvent,
  EventClass,
  EventLevel,
  EventPhase,
  EventType,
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

  constructor(sid: string, clock: Clock, listener?: (event: CouncilEvent) => void) {
    this.sid = sid;
    this.clock = clock;
    this.listener = listener;
    this.origin = clock.monotonic();
  }

  /** Appends a buffer in order. Returns the `seq` of each draft. */
  append(drafts: readonly Draft[]): number[] {
    const seqs: number[] = [];
    for (const draft of drafts) {
      const seq = this.events.length + 1;
      seqs.push(seq);
      const parent = draft.parent === undefined ? undefined : seqs[draft.parent];
      const event: CouncilEvent = {
        v: 1,
        sid: this.sid,
        seq,
        ts: this.clock.now(),
        t: Math.max(0, Math.round(this.clock.monotonic() - this.origin)),
        type: draft.type,
        cls: classOf(draft.type),
        lvl: levelOf(draft.type),
        round: draft.round,
        phase: draft.phase,
        seat: draft.seat,
        call: draft.call ?? null,
        att: draft.att ?? null,
        parent: parent ?? null,
        data: draft.data,
      };
      this.events.push(event);
      this.listener?.(event);
    }
    return seqs;
  }
}
