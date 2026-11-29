import type { CouncilEvent, Verdict } from "@/core/types";
import { streamedAnswer, type SeatState } from "@/hall/stage";

/** One note a seat's answer received from another seat, and what the seat did with it. */
export interface ReaderNote {
  round: number;
  fromSeat: number;
  score: number;
  text: string;
  /** `null` until the seat has revised after this note. */
  verdict: Verdict | null;
  reason: string | null;
}

/** What the reader shows of one seat, from the core events alone (ui-ux-v3 §3.5). */
export interface ReaderData {
  seat: number;
  /** The latest answer or revision the seat submitted. */
  text: string;
  /** The first answer, only when a revision followed it: the left side of "Draft → Revised". */
  draft: string | null;
  /** The latest revision. */
  revised: string | null;
  notes: ReaderNote[];
  /** What the model thought before its latest answer or revision. */
  thought: string;
  /** How long its latest call took, as measured; `null` when the log has no time. */
  ms: number | null;
  /** Median score after the latest scoring. */
  score: number | null;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function labelOf(event: CouncilEvent, seat: number): string | null {
  const labels = event.data.labels;
  if (!Array.isArray(labels)) return null;
  for (const item of labels) {
    const row = record(item);
    if (row.seat === seat && typeof row.label === "string") return row.label;
  }
  return null;
}

/**
 * The reader's data for one seat. The notes are the critiques that named this seat's answer, and they
 * appear once their round's scores are in: the authors stay behind `A B C` until then (the scores
 * table is what reveals them, as in the inspector). A seat's verdict on a note comes from its
 * revision in the next round, keyed by the label of the seat that wrote the note.
 */
export function readerFromEvents(events: readonly CouncilEvent[], seat: number): ReaderData {
  const answers: string[] = [];
  const revisions: Array<{ round: number; text: string; decisions: Array<{ targetLabel: string; verdict: Verdict; reason: string }> }> = [];
  const labels = new Map<number, string>();
  const scored = new Set<number>();
  const critiques: Array<{ round: number; voter: number; voterLabel: string; votes: Array<{ targetLabel: string; score: number; issue: string }> }> = [];
  let thought = "";
  let ms: number | null = null;
  let score: number | null = null;

  for (const event of events) {
    if (event.cls !== "core") continue;
    const data = record(event.data);
    switch (event.type) {
      case "answer.submitted":
        if (event.seat === seat && typeof data.text === "string") answers.push(data.text);
        break;
      case "revision.submitted":
        if (event.seat === seat && typeof data.text === "string" && event.round !== null) {
          revisions.push({ round: event.round, text: data.text, decisions: Array.isArray(data.decisions) ? (data.decisions as never) : [] });
        }
        break;
      case "phase.started":
        if (event.phase === "critique" && event.round !== null) {
          const label = labelOf(event, seat);
          if (label !== null) labels.set(event.round, label);
        }
        break;
      case "critique.submitted":
        if (typeof event.seat === "number" && event.round !== null && Array.isArray(data.votes)) {
          critiques.push({ round: event.round, voter: event.seat, voterLabel: String(data.voterLabel), votes: data.votes as never });
        }
        break;
      case "scores.computed": {
        if (typeof data.round === "number") scored.add(data.round);
        const table = Array.isArray(data.table) ? data.table : [];
        const row = table.map(record).find((item) => item.seat === seat);
        if (row && typeof row.median === "number") score = row.median;
        break;
      }
      case "call.completed":
        if (event.seat === seat && (event.phase === "answer" || event.phase === "revise")) {
          const latency = data.latencyMs;
          ms = typeof latency === "number" && Number.isFinite(latency) && latency > 0 ? latency : null;
          thought = typeof data.reasoning === "string" ? data.reasoning : "";
        }
        break;
      default:
        break;
    }
  }

  const notes: ReaderNote[] = [];
  for (const critique of critiques) {
    const label = labels.get(critique.round);
    if (label === undefined || !scored.has(critique.round)) continue;
    const vote = critique.votes.find((item) => item.targetLabel === label);
    if (!vote) continue;
    const reply = revisions.find((item) => item.round === critique.round + 1);
    const decision = reply?.decisions.find((item) => item.targetLabel === critique.voterLabel);
    notes.push({
      round: critique.round,
      fromSeat: critique.voter,
      score: vote.score,
      text: vote.issue,
      verdict: decision?.verdict ?? null,
      reason: decision?.reason ?? null,
    });
  }
  notes.sort((a, b) => a.round - b.round || a.fromSeat - b.fromSeat);

  const lastRevision = revisions.at(-1) ?? null;
  const first = answers[0] ?? null;
  return {
    seat,
    text: lastRevision?.text ?? answers.at(-1) ?? "",
    draft: lastRevision && first !== null ? first : null,
    revised: lastRevision?.text ?? null,
    notes,
    thought,
    ms,
    score,
  };
}

/**
 * Lays the stage's live state over the events' view of a seat: the text as far as it has streamed (a
 * revision's answer only from its `ANSWER` line on), the thought of the call in flight, the measured
 * time and the score the stage already shows. `flowing` is true while the answer text is arriving.
 */
export function withLive(data: ReaderData, seat: SeatState): { data: ReaderData; flowing: boolean; thoughtFlowing: boolean } {
  // A failed seat shows what its cut-short call had streamed, but nothing is arriving any more.
  const streamed = seat.status === "writing" || seat.status === "failed" ? streamedAnswer(seat.stream) : "";
  const thought = seat.thought.trim() !== "" ? seat.thought : data.thought;
  const active = seat.status === "writing" || seat.status === "reading";
  return {
    data: {
      ...data,
      text: streamed !== "" ? streamed : (seat.text ?? data.text),
      thought,
      ms: seat.ms ?? data.ms,
      score: seat.score ?? data.score,
    },
    flowing: seat.status === "writing" && streamed !== "",
    thoughtFlowing: active && seat.thought.trim() !== "" && seat.stream.raw === "",
  };
}
