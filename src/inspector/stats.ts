import type { CouncilEvent, EventPhase } from "@/core/types";
import { callRows } from "./calls";

export interface PhaseTotal {
  phase: EventPhase;
  calls: number;
  retries: number;
  averageMs: number | null;
  tokens: number | null;
  /** Input and output sums, present only when a call of the phase reported both. */
  split?: { input: number; output: number };
}

export interface SessionStats {
  /** Duration of every finished call. */
  durations: number[];
  medianMs: number | null;
  slowestMs: number | null;
  phases: PhaseTotal[];
}

function tokenCount(usage: unknown): number | null {
  if (!usage || typeof usage !== "object") return null;
  const record = usage as Record<string, unknown>;
  if (typeof record.total === "number") return record.total;
  const sum = (typeof record.input === "number" ? record.input : 0) + (typeof record.output === "number" ? record.output : 0);
  return sum > 0 ? sum : null;
}

/** Latency and token totals over the calls seen so far. One pass over rows and events. */
export function sessionStats(events: readonly CouncilEvent[]): SessionStats {
  const rows = callRows(events);
  const byPhase = new Map<EventPhase, { calls: number; retries: number; ms: number[]; tokens: number | null }>();
  const durations: number[] = [];
  const phaseOf = new Map<string, EventPhase>();
  for (const row of rows) {
    if (row.phase === null) continue;
    phaseOf.set(row.call, row.phase);
    const total = byPhase.get(row.phase) ?? { calls: 0, retries: 0, ms: [], tokens: null };
    total.calls += 1;
    total.retries += Math.max(0, row.attempts - 1);
    if (row.durationMs !== null) {
      total.ms.push(row.durationMs);
      durations.push(row.durationMs);
    }
    byPhase.set(row.phase, total);
  }
  const splits = new Map<EventPhase, { input: number; output: number }>();
  for (const event of events) {
    if (event.type !== "call.completed" || event.call === null) continue;
    const tokens = tokenCount(event.data.usage);
    const phase = phaseOf.get(event.call);
    const total = phase ? byPhase.get(phase) : undefined;
    if (total && tokens !== null) total.tokens = (total.tokens ?? 0) + tokens;
    const { input, output } = (event.data.usage ?? {}) as { input?: unknown; output?: unknown };
    if (phase && typeof input === "number" && typeof output === "number") {
      const sum = splits.get(phase) ?? { input: 0, output: 0 };
      splits.set(phase, { input: sum.input + input, output: sum.output + output });
    }
  }
  const sorted = [...durations].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const medianMs =
    sorted.length === 0 ? null : sorted.length % 2 === 1 ? (sorted[mid] as number) : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
  const order: EventPhase[] = ["answer", "critique", "revise", "score", "referee"];
  return {
    durations,
    medianMs,
    slowestMs: sorted.length === 0 ? null : (sorted.at(-1) as number),
    phases: order.flatMap((phase) => {
      const total = byPhase.get(phase);
      if (!total) return [];
      const split = splits.get(phase);
      return [
        {
          phase,
          calls: total.calls,
          retries: total.retries,
          averageMs: total.ms.length === 0 ? null : total.ms.reduce((sum, value) => sum + value, 0) / total.ms.length,
          tokens: total.tokens,
          ...(split === undefined ? {} : { split }),
        },
      ];
    }),
  };
}

export interface CallExtras {
  adapter: string | null;
  model: string | null;
  ttftMs: number | null;
  usage: { input: number | null; output: number | null; total: number | null } | null;
  finish: string | null;
  exitCode: number | null;
}

function pick(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Optional provider facts a recording may carry on `call.started` / `call.completed`. `null` is "not reported". */
export function callExtras(events: readonly CouncilEvent[], call: string): CallExtras {
  const extras: CallExtras = { adapter: null, model: null, ttftMs: null, usage: null, finish: null, exitCode: null };
  for (const event of events) {
    if (event.call !== call) continue;
    const data = event.data;
    if (event.type === "call.started") {
      if (typeof data.adapter === "string") extras.adapter = data.adapter;
      if (typeof data.model === "string") extras.model = data.model;
    }
    if (event.type === "call.completed") {
      extras.ttftMs = pick(data.ttftMs) ?? extras.ttftMs;
      extras.finish = typeof data.finish === "string" ? data.finish : extras.finish;
      extras.exitCode = pick(data.exitCode) ?? extras.exitCode;
      if (data.usage && typeof data.usage === "object") {
        const usage = data.usage as Record<string, unknown>;
        const input = pick(usage.input);
        const output = pick(usage.output);
        extras.usage = {
          input,
          output,
          total: pick(usage.total) ?? (input !== null || output !== null ? (input ?? 0) + (output ?? 0) : null),
        };
      }
    }
  }
  return extras;
}

export interface SeatStat {
  seat: number;
  /** Words of the answer and revision texts the seat wrote. */
  words: number;
  /** Model calls the seat made (referee excluded). */
  calls: number;
  /** Attempts beyond the first, over all of the seat's calls. */
  retries: number;
  /** Sum of the measured call times; `null` when no call has one. */
  totalMs: number | null;
  averageMs: number | null;
  /** Mean time to first token over the calls that streamed; `null` when none did. */
  ttftMs: number | null;
  /** Tokens the seat's calls reported; `null` when the provider reported none. */
  tokens: number | null;
}

function wordCount(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

/** One row per seat that made a call, from the events alone: words, calls, retries, times and tokens. */
export function seatStats(events: readonly CouncilEvent[]): SeatStat[] {
  const rows = callRows(events);
  const seatOfCall = new Map<string, number>();
  const acc = new Map<number, { words: number; calls: number; retries: number; ms: number[]; ttft: number[]; tokens: number | null }>();
  const slot = (seat: number) => {
    let found = acc.get(seat);
    if (!found) {
      found = { words: 0, calls: 0, retries: 0, ms: [], ttft: [], tokens: null };
      acc.set(seat, found);
    }
    return found;
  };
  for (const row of rows) {
    if (typeof row.seat !== "number") continue;
    seatOfCall.set(row.call, row.seat);
    const total = slot(row.seat);
    total.calls += 1;
    total.retries += Math.max(0, row.attempts - 1);
    if (row.durationMs !== null) total.ms.push(row.durationMs);
  }
  for (const event of events) {
    if (typeof event.seat !== "number") continue;
    if ((event.type === "answer.submitted" || event.type === "revision.submitted") && typeof event.data.text === "string") {
      slot(event.seat).words += wordCount(event.data.text);
    }
    if (event.type !== "call.completed" || event.call === null) continue;
    const seat = seatOfCall.get(event.call);
    if (seat === undefined) continue;
    const total = slot(seat);
    const ttft = pick(event.data.ttftMs);
    if (ttft !== null && ttft > 0) total.ttft.push(ttft);
    const tokens = tokenCount(event.data.usage);
    if (tokens !== null) total.tokens = (total.tokens ?? 0) + tokens;
  }
  const mean = (values: number[]) => (values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0) / values.length);
  return [...acc]
    .sort(([a], [b]) => a - b)
    .map(([seat, total]) => ({
      seat,
      words: total.words,
      calls: total.calls,
      retries: total.retries,
      totalMs: total.ms.length === 0 ? null : total.ms.reduce((sum, value) => sum + value, 0),
      averageMs: mean(total.ms),
      ttftMs: mean(total.ttft),
      tokens: total.tokens,
    }));
}
