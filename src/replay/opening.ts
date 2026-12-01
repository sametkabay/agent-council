import type { CouncilEvent } from "@/core/types";
import { failedCallEvent } from "@/hall/resultView";
import { wasStopped } from "@/hall/stopped";
import type { ReplayOpening } from "./controller";
import type { ReplaySource } from "./ReplayView";

/**
 * Where a recording opens (ui-ux-v3 §4.7).
 * - The sample record opens at the start and plays by itself: it is there to be watched.
 * - A finished session opens on its last step, with the final cards in front of the user as they just saw them.
 * - A failed session opens on the call that took it down, so the cause is the first thing in view.
 * - A stopped session is not a failed call: it opens on its last step like a finished one.
 */
export function replayOpening(events: readonly CouncilEvent[], kind: ReplaySource["kind"]): ReplayOpening {
  if (kind === "demo") return "start";
  if (!events.some((event) => event.type === "session.failed") || wasStopped(events)) return "end";
  // The same call the result screen names (`failedCallEvent`): the one `session.failed` names, else the lowest failed seat.
  const call = failedCallEvent(events);
  return call === null ? "end" : { seq: call.seq };
}

/** The sample record plays itself from the start. Everything else waits for Play. */
export function autoplays(kind: ReplaySource["kind"]): boolean {
  return kind === "demo";
}
