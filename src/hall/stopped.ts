import type { CouncilEvent } from "@/core/types";

/**
 * "Stopped" is not a storage state (ui-ux-v3 §10.1). A session the user stopped is stored as a failed
 * one, and it is told apart from the core events: the provider client turns a call cut short by the
 * abort signal into `Cancelled`, and the engine's `session.failed` names that call
 * ("answer.1.0 failed: Cancelled"). Every other failure carries a different reason.
 */
const CANCELLED_TAIL = /:\s*(?:cancelled|canceled|aborted)\.?\s*$/i;

/** The failure message of a session the user stopped. */
export function isStoppedMessage(message: string | null | undefined): boolean {
  return typeof message === "string" && CANCELLED_TAIL.test(message);
}

/** True when the events end in a `session.failed` that was a user's stop. */
export function wasStopped(events: readonly CouncilEvent[]): boolean {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index] as CouncilEvent;
    if (event.type === "session.failed") return isStoppedMessage(typeof event.data.message === "string" ? event.data.message : null);
  }
  return false;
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
