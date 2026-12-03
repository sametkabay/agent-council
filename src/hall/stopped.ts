import type { CouncilEvent } from "@/core/types";

/**
 * "Stopped" is not a storage state (ui-ux-v3 §10.1). A session the user stopped is stored as a failed
 * one, and it is told apart from the core events: the provider client turns a call cut short by the
 * abort signal into `Cancelled`, and the engine's `session.failed` names that call
 * ("answer.1.0 failed: Cancelled"). The pattern matches the engine's own "<call> failed: <reason>" form
 * only, so a provider's "HTTP 499: Cancelled" stays a plain failure.
 */
const CANCELLED_TAIL = / failed: (?:cancelled|canceled|aborted)\.?\s*$/i;

/**
 * The message of one call the stop cut short: the provider client's own `Cancelled` (its abort). Only the
 * whole message counts, so a provider's "HTTP 499: Cancelled" is still a plain failure.
 */
export function isCancelledCallMessage(message: string | null | undefined): boolean {
  return typeof message === "string" && /^(?:cancelled|canceled|aborted)\.?$/i.test(message.trim());
}

/** The failure message of a session the user stopped. */
export function isStoppedMessage(message: string | null | undefined): boolean {
  return typeof message === "string" && CANCELLED_TAIL.test(message);
}

/** True when the events end in a `session.failed` that was a user's stop. */
export function wasStopped(events: readonly CouncilEvent[]): boolean {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index] as CouncilEvent;
    // A session that was resumed (and finished or is running) is not stopped, whatever stopped it before.
    if (event.type === "session.resumed" || event.type === "session.completed") return false;
    if (event.type === "session.failed") return isStoppedMessage(typeof event.data.message === "string" ? event.data.message : null);
  }
  return false;
}

/** True once the log has a scoring round: a stopped session may still have scores from an earlier round. */
export function hasScores(events: readonly CouncilEvent[]): boolean {
  return events.some((event) => event.type === "scores.computed");
}

export interface AnswerProgress {
  /** Seats that have an answer of their own in the log. */
  done: number;
  total: number;
}

/** "3/6 answers finished": seats with a submitted answer, of the seats the session was made with. */
export function answerProgress(events: readonly CouncilEvent[]): AnswerProgress {
  const created = events.find((event) => event.type === "session.created");
  const config = (created?.data.config ?? {}) as { agentCount?: unknown };
  const total = typeof config.agentCount === "number" ? config.agentCount : 0;
  const seats = new Set<number>();
  for (const event of events) if (event.type === "answer.submitted" && typeof event.seat === "number") seats.add(event.seat);
  return { done: seats.size, total };
}
