import type { CouncilEvent, EventPhase } from "@/core/types";
import { latencyOf, listCalls, type CallListItem } from "./callView";
import type { Seat } from "./logFilter";

export type CallStatus = "queued" | "running" | "done" | "failed" | "retry" | "cancelled" | "skipped";

export interface CallRow extends CallListItem {
  status: CallStatus;
  /** Time the call took: the attempts' own `latencyMs`, or for old recordings the clock from the first `call.started` to the last end. Null while running. */
  durationMs: number | null;
  /** A call running now whose reply text has begun to arrive: its word is "Writing", not "Thinking". Live rows only. */
  writing?: boolean;
}

/** What the provider client says for a call the user's stop cut short (`ProviderError("Cancelled")`). */
const CANCELLED = /^(?:cancelled|canceled|aborted)\.?$/i;

export interface CallSelection {
  seat: Seat | "all";
  phase: EventPhase | "all";
  round: number | "all";
}

export const ALL_CALLS: CallSelection = { seat: "all", phase: "all", round: "all" };

export const CALL_PHASES: readonly EventPhase[] = ["answer", "critique", "revise", "score", "referee"];

/** The calls of a log with their status. `events` is what has happened so far, in order. */
export function callRows(events: readonly CouncilEvent[]): CallRow[] {
  const base = listCalls(events);
  const firstStart = new Map<string, number>();
  const lastEnd = new Map<string, number>();
  /** Measured time of the finished attempts of a call; `null` once one of them has no `latencyMs` (old recordings). */
  const measured = new Map<string, number | null>();
  const finished = new Set<string>();
  const closed = new Map<string, "done" | "failed">();
  const retrying = new Set<string>();
  const lastFailure = new Map<string, string>();
  for (const event of events) {
    if (event.call === null) continue;
    if (event.type === "call.failed") lastFailure.set(event.call, typeof event.data.message === "string" ? event.data.message.trim() : "");
    if (event.type === "call.started" && !firstStart.has(event.call)) firstStart.set(event.call, event.t);
    if (event.type === "call.completed" || event.type === "call.failed") {
      lastEnd.set(event.call, event.t);
      const latency = latencyOf(event);
      const sofar = measured.get(event.call);
      measured.set(event.call, latency === null || sofar === null ? null : (sofar ?? 0) + latency);
    }
    if (event.type === "call.retry") retrying.add(event.call);
    if (event.type === "call.started") retrying.delete(event.call);
    if (event.type === "referee.summary.completed") closed.set(event.call, "done");
    if (event.type === "referee.summary.failed") closed.set(event.call, "failed");
    if (event.type === "call.completed") finished.add(event.call);
  }
  return base.map((item) => {
    const closedAs = closed.get(item.call);
    let status: CallStatus;
    if (closedAs) status = closedAs;
    else if (item.outcome === "completed") status = "done";
    else if (item.outcome === "failed") status = retrying.has(item.call) ? "retry" : CANCELLED.test(lastFailure.get(item.call) ?? "") ? "cancelled" : "failed";
    else if (item.attempts === 0) status = "queued";
    else status = item.attempts > 1 ? "retry" : "running";
    const start = firstStart.get(item.call);
    const end = lastEnd.get(item.call);
    const latency = measured.get(item.call) ?? null;
    return {
      ...item,
      status,
      durationMs:
        status !== "done"
          ? null
          : latency !== null
            ? latency
            : start !== undefined && end !== undefined
              ? Math.max(0, end - start)
              : null,
    };
  });
}

export function selectCalls(rows: readonly CallRow[], selection: CallSelection): CallRow[] {
  return rows.filter(
    (row) =>
      (selection.seat === "all" || row.seat === selection.seat) &&
      (selection.phase === "all" || row.phase === selection.phase) &&
      (selection.round === "all" || row.round === selection.round),
  );
}

/** What a selector can offer: only values the log really has. */
export function callFacets(rows: readonly CallRow[]): { seats: Seat[]; phases: EventPhase[]; rounds: number[] } {
  const seats = new Set<Seat>();
  const phases = new Set<EventPhase>();
  const rounds = new Set<number>();
  for (const row of rows) {
    if (row.seat !== null) seats.add(row.seat);
    if (row.phase !== null) phases.add(row.phase);
    if (row.round !== null) rounds.add(row.round);
  }
  return {
    seats: [...seats].sort((a, b) => (a === "hakem" ? 1 : b === "hakem" ? -1 : a - b)),
    phases: CALL_PHASES.filter((phase) => phases.has(phase)),
    rounds: [...rounds].sort((a, b) => a - b),
  };
}

/** The call the replay position belongs to: the last event that names a call. */
export function currentCall(events: readonly CouncilEvent[]): string | null {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const call = (events[index] as CouncilEvent).call;
    if (call !== null) return call;
  }
  return null;
}

/** The `seq` of the next phase start after `seq`, or null. */
export function nextPhaseSeq(events: readonly CouncilEvent[], seq: number): number | null {
  return events.find((event) => event.seq > seq && event.type === "phase.started")?.seq ?? null;
}

/** The `seq` of the phase start at or before the step before `seq`; 0 when there is none. */
export function previousPhaseSeq(events: readonly CouncilEvent[], seq: number): number {
  let found = 0;
  for (const event of events) {
    if (event.seq >= seq) break;
    if (event.type === "phase.started") found = event.seq;
  }
  return found;
}
