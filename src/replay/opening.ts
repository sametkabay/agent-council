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
  // `session.failed` names the call that took the session down (the message starts with the call id, then "failed:").
  // Seats run in parallel, so the last failure in the log may be another seat's attempt that a retry already repaired.
  const message = (events[failedAt] as CouncilEvent).data.message;
  let fallback: number | null = null;
  for (let index = failedAt - 1; index >= 0; index -= 1) {
    const event = events[index] as CouncilEvent;
    if (event.type !== "call.failed") continue;
    if (typeof message === "string" && event.call && message.startsWith(`${event.call} failed:`)) return { seq: event.seq };
    fallback ??= event.seq;
  }
  return fallback === null ? "end" : { seq: fallback };
}

/** The sample record plays itself from the start. Everything else waits for Play. */
export function autoplays(kind: ReplaySource["kind"]): boolean {
  return kind === "demo";
}
