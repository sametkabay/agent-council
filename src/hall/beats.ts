import type { CouncilEvent } from "@/core/types";
import { BEAT, REDUCED_MS, scaled, type Speed } from "./tokens";

export type BeatId =
  | "write"
  | "deal-notes"
  | "shuffle-deal"
  | "seal"
  | "collect"
  | "score"
  | "result"
  | "referee"
  | "error";

/** One visual beat. `core` always plays unless the queue is instant; `ornament` is dropped at 2×. */
export interface Beat {
  id: BeatId;
  core: number;
  ornament: number;
}

function dealMs(count: number): number {
  return BEAT.deal + BEAT.dealStagger * Math.max(0, count - 1);
}

/** The beat an event starts, or `null` when it only updates state (calls, parses, traces). */
export function beatOf(event: CouncilEvent, alive: number): Beat | null {
  switch (event.type) {
    case "phase.started":
      if (event.phase === "answer") return { id: "write", core: BEAT.write, ornament: 0 };
      if (event.phase === "revise") return { id: "deal-notes", core: dealMs(alive) + BEAT.write, ornament: 0 };
      if (event.phase === "critique") return { id: "shuffle-deal", core: dealMs(alive), ornament: BEAT.shuffle };
      return null;
    case "phase.completed":
      if (event.phase === "score" || event.phase === null) return null;
      return {
        id: "collect",
        core: BEAT.collect + BEAT.collectStagger * Math.max(0, alive - 1),
        ornament: BEAT.gavel,
      };
    case "answer.submitted":
    case "critique.submitted":
      return { id: "seal", core: BEAT.seal, ornament: 0 };
    case "revision.submitted": {
      const decisions = Array.isArray(event.data.decisions) ? event.data.decisions.length : 0;
      return { id: "seal", core: BEAT.seal + BEAT.flip + BEAT.stamp * Math.min(decisions, 6), ornament: 0 };
    }
    case "scores.computed":
      return { id: "score", core: BEAT.score, ornament: BEAT.scoreCount };
    case "ranking.final":
      return { id: "result", core: BEAT.result, ornament: 0 };
    case "referee.summary.completed":
      return { id: "referee", core: BEAT.referee, ornament: 0 };
    case "session.failed":
      return { id: "error", core: BEAT.error, ornament: 0 };
    default:
      return null;
  }
}

export interface Group {
  events: CouncilEvent[];
  beat: Beat | null;
}

/**
 * Takes the next group from the head of the queue. Events that draw nothing ride along with the
 * visual event after them. Seals of one phase arrive as a burst (the engine flushes a phase at
 * once), so they become one beat with a stagger instead of one beat per seat. A collection that
 * is followed by the tally is one beat too, so a normal phase leaves three beats in the queue.
 */
export function takeGroup(pending: readonly CouncilEvent[], alive: number): { group: Group; used: number } | null {
  if (pending.length === 0) return null;
  const events: CouncilEvent[] = [];
  let index = 0;
  let beat: Beat | null = null;
  while (index < pending.length) {
    const event = pending[index] as CouncilEvent;
    const next = beatOf(event, alive);
    if (next === null) {
      events.push(event);
      index += 1;
      continue;
    }
    beat = next;
    events.push(event);
    index += 1;
    break;
  }
  if (beat?.id === "seal") {
    let seals = 1;
    while (index < pending.length) {
      const event = pending[index] as CouncilEvent;
      const next = beatOf(event, alive);
      if (next !== null && next.id !== "seal") break;
      events.push(event);
      index += 1;
      if (next !== null) {
        seals += 1;
        beat = { ...beat, core: beat.core + Math.max(next.core - BEAT.seal, 0) };
      }
    }
    beat = { ...beat, core: beat.core + BEAT.sealStagger * (seals - 1) };
  }
  if (beat?.id === "collect") {
    // The tally follows the collection of a scoring phase at once: one beat, not two.
    let probe = index;
    const skipped: CouncilEvent[] = [];
    while (probe < pending.length) {
      const event = pending[probe] as CouncilEvent;
      const next = beatOf(event, alive);
      skipped.push(event);
      probe += 1;
      if (next === null) continue;
      if (next.id === "score") {
        events.push(...skipped);
        index = probe;
        beat = { id: "collect", core: beat.core + next.core, ornament: beat.ornament + next.ornament };
      }
      break;
    }
  }
  return { group: { events, beat }, used: index };
}

/** Visual beats waiting in the queue (the one being played is not counted). */
export function pendingBeats(pending: readonly CouncilEvent[], alive: number): number {
  let count = 0;
  let rest = pending;
  for (;;) {
    const taken = takeGroup(rest, alive);
    if (taken === null) return count;
    if (taken.group.beat !== null) count += 1;
    rest = rest.slice(taken.used);
  }
}

/** How long the stage holds after a group is applied. `pace` stretches the hold (never the reduced fade). */
export function holdMs(beat: Beat | null, speed: Speed, reduced: boolean, pace = 1): number {
  if (beat === null) return 0;
  if (reduced) return REDUCED_MS;
  return Math.round((scaled(beat.core, speed) + scaled(beat.ornament, speed, true)) * pace);
}
