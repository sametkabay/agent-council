import type { RankedSeat } from "@/core/rank";
import type { CouncilEvent, EventPhase } from "@/core/types";
import type { LiveStream } from "./controller";

export interface StripInfo {
  round: number;
  rounds: number;
  phase: EventPhase | "idle" | "done" | "failed";
  /** Distinct calls so far (a retry is the same call): those started in the log, plus live calls the log does not have yet. */
  calls: number;
  /** Live calls that are still running. Zero for a finished log. */
  running: number;
  /** Known only for a finished log. */
  totalCalls: number | null;
  /** Why the session stopped, when it did. */
  stopped: string | null;
}

/** Distinct calls that started: retries of one call id count once; an event without a call id counts as one. */
function countCalls(events: readonly CouncilEvent[]): number {
  const seen = new Set<string>();
  let anonymous = 0;
  for (const event of events) {
    if (event.type !== "call.started") continue;
    if (event.call === null) anonymous += 1;
    else seen.add(event.call);
  }
  return seen.size + anonymous;
}

/**
 * The status line above the hall, from the events applied so far. A live session also passes its
 * running streams: a call is counted once, either from the log or from its stream, never both.
 */
export function stripInfo(
  applied: readonly CouncilEvent[],
  all: readonly CouncilEvent[],
  open: boolean,
  streams: readonly LiveStream[] = [],
): StripInfo {
  let round = 1;
  let rounds = 2;
  let phase: StripInfo["phase"] = "idle";
  let calls = 0;
  let stopped: string | null = null;
  const logged = new Set<string>();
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
        // A retry writes a second `call.started` for the same call id; it is one call, as the inspector lists it.
        if (event.call === null) calls += 1;
        else if (!logged.has(event.call)) {
          logged.add(event.call);
          calls += 1;
        }
        break;
      case "session.completed":
        phase = "done";
        break;
      case "session.resumed":
        phase = event.phase ?? "idle";
        stopped = null;
        break;
      case "session.failed":
        phase = "failed";
        stopped = typeof event.data.message === "string" ? event.data.message : typeof event.data.code === "string" ? event.data.code : "failed";
        break;
      default:
        break;
    }
  }
  // Live calls join the count only while the log lacks them; the phase end writes them to the log.
  const unlogged = open ? streams.filter((stream) => !logged.has(stream.call)) : [];
  const totalCalls = open ? null : countCalls(all);
  return {
    round,
    rounds,
    phase,
    calls: calls + unlogged.length,
    running: unlogged.filter((stream) => !stream.done).length,
    totalCalls,
    stopped,
  };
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
