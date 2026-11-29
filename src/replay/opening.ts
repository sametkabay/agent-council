import type { CouncilEvent } from "@/core/types";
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
  let failedAt = -1;
  for (let index = events.length - 1; index >= 0; index -= 1) {
    if ((events[index] as CouncilEvent).type === "session.failed") {
      failedAt = index;
      break;
    }
  }
  if (failedAt < 0 || wasStopped(events)) return "end";
  // The last call that failed before the session did: its retries ran out, so it is the one that ended the session.
  for (let index = failedAt - 1; index >= 0; index -= 1) {
    const event = events[index] as CouncilEvent;
    if (event.type === "call.failed") return { seq: event.seq };
  }
  return "end";
}

/** The sample record plays itself from the start. Everything else waits for Play. */
export function autoplays(kind: ReplaySource["kind"]): boolean {
  return kind === "demo";
}
