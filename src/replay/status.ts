import type { RankedSeat } from "@/core/rank";
import type { CouncilEvent, EventPhase } from "@/core/types";

export interface StripInfo {
  round: number;
  rounds: number;
  phase: EventPhase | "idle" | "done" | "failed";
  /** `call.started` events so far. */
  calls: number;
  /** Known only for a finished log. */
  totalCalls: number | null;
  /** Why the session stopped, when it did. */
  stopped: string | null;
}

/** The status line above the hall, from the events applied so far. */
export function stripInfo(applied: readonly CouncilEvent[], all: readonly CouncilEvent[], open: boolean): StripInfo {
  let round = 1;
  let rounds = 2;
  let phase: StripInfo["phase"] = "idle";
  let calls = 0;
  let stopped: string | null = null;
  for (const event of applied) {
    if (event.round !== null) round = event.round;
    switch (event.type) {
      case "session.created": {
        const config = (event.data.config ?? {}) as Record<string, unknown>;
        if (typeof config.rounds === "number") rounds = config.rounds;
        break;
      }
      case "phase.started":
        if (event.phase !== null) phase = event.phase;
        break;
      case "referee.summary.started":
        phase = "referee";
        break;
      case "call.started":
        calls += 1;
        break;
      case "session.completed":
        phase = "done";
        break;
      case "session.failed":
        phase = "failed";
        stopped = typeof event.data.message === "string" ? event.data.message : typeof event.data.code === "string" ? event.data.code : "failed";
        break;
      default:
        break;
    }
  }
  const totalCalls = open ? null : all.reduce((sum, event) => sum + (event.type === "call.started" ? 1 : 0), 0);
  return { round, rounds, phase, calls, totalCalls, stopped };
}

/** The latest ranking the log has shown: the final one, else the last round's table. */
export function standing(applied: readonly CouncilEvent[]): RankedSeat[] {
  for (let index = applied.length - 1; index >= 0; index -= 1) {
    const event = applied[index] as CouncilEvent;
    if (event.type === "ranking.final" && Array.isArray(event.data.ranking)) return event.data.ranking as RankedSeat[];
    if (event.type === "scores.computed" && Array.isArray(event.data.table)) return event.data.table as RankedSeat[];
  }
  return [];
}
