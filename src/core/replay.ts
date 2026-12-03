import type { CouncilEvent, CritiqueDecision, ScoreVote } from "./types.ts";
import type { RankedSeat } from "./rank.ts";

export interface ReplayRound {
  round: number;
  /** Anonymous label of each seat in this round's scoring. */
  labels: Array<{ seat: number; label: string }>;
  /** Latest text per seat once the writing phase of this round ended. */
  texts: Array<{ seat: number; text: string }>;
  critiques: Array<{ seat: number; voterLabel: string; votes: ScoreVote[] }>;
  revisions: Array<{
    seat: number;
    decisions: CritiqueDecision[];
    text: string;
    diffRatio: number;
  }>;
  table: RankedSeat[];
  w: number | null;
}

export interface ReplayState {
  sid: string;
  question: string;
  seed: number;
  agentCount: number;
  rounds: ReplayRound[];
  status: "running" | "completed" | "failed";
  ranking: RankedSeat[];
  winnerSeat: number | null;
  winnerText: string | null;
  summary:
    | { state: "pending" }
    | { state: "skipped"; reason: string }
    | { state: "completed"; text: string }
    | { state: "failed"; reason: string };
  failure: { code: string; message: string } | null;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

/** Parses exported NDJSON. Rejects anything that is not a v1 envelope with strictly rising `seq`. */
export function parseNdjson(text: string): CouncilEvent[] {
  const events: CouncilEvent[] = [];
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue;
    const raw = record(JSON.parse(line));
    if (raw.v !== 1 || typeof raw.seq !== "number" || typeof raw.type !== "string") {
      throw new Error("not a council event");
    }
    const previous = events.at(-1);
    if (previous && raw.seq <= previous.seq) throw new Error("seq must rise");
    events.push(raw as unknown as CouncilEvent);
  }
  return events;
}

/**
 * Rebuilds a finished (or failed) session from `core` events alone. It never calls a model.
 * Trace events are ignored, so a trace-free export replays the same as a full one.
 */
export function replaySession(events: readonly CouncilEvent[]): ReplayState {
  const state: ReplayState = {
    sid: "",
    question: "",
    seed: 0,
    agentCount: 0,
    rounds: [],
    status: "running",
    ranking: [],
    winnerSeat: null,
    winnerText: null,
    summary: { state: "pending" },
    failure: null,
  };
  const latest = new Map<number, string>();
  const roundOf = (round: number): ReplayRound => {
    let found = state.rounds.find((item) => item.round === round);
    if (!found) {
      found = { round, labels: [], texts: [], critiques: [], revisions: [], table: [], w: null };
      state.rounds.push(found);
    }
    return found;
  };
  for (const event of events) {
    if (event.cls !== "core") continue;
    const data = record(event.data);
    const seat = typeof event.seat === "number" ? event.seat : null;
    switch (event.type) {
      case "session.created": {
        state.sid = event.sid;
        state.question = String(data.question);
        state.seed = Number(data.seed);
        state.agentCount = Number(record(data.config).agentCount);
        break;
      }
      case "answer.submitted":
        if (seat !== null) latest.set(seat, String(data.text));
        break;
      case "revision.submitted":
        if (seat !== null && event.round !== null) {
          latest.set(seat, String(data.text));
          // A resumed session may write a seat's revision again; the latest one stands.
          const round = roundOf(event.round);
          round.revisions = round.revisions.filter((item) => item.seat !== seat);
          round.revisions.push({
            seat,
            decisions: data.decisions as CritiqueDecision[],
            text: String(data.text),
            diffRatio: Number(data.diffRatio),
          });
        }
        break;
      case "phase.started":
        if (event.phase === "critique" && event.round !== null) {
          const round = roundOf(event.round);
          round.labels = data.labels as ReplayRound["labels"];
          round.texts = [...latest].map(([owner, text]) => ({ seat: owner, text }));
        }
        break;
      case "critique.submitted":
        if (seat !== null && event.round !== null) {
          // Same for a critique: a seat is in the list once.
          const round = roundOf(event.round);
          round.critiques = round.critiques.filter((item) => item.seat !== seat);
          round.critiques.push({
            seat,
            voterLabel: String(data.voterLabel),
            votes: data.votes as ScoreVote[],
          });
        }
        break;
      case "scores.computed": {
        const round = roundOf(Number(data.round));
        round.table = data.table as RankedSeat[];
        round.w = typeof data.w === "number" ? data.w : null;
        break;
      }
      case "ranking.final":
        state.ranking = data.ranking as RankedSeat[];
        state.winnerSeat = Number(data.winnerSeat);
        state.winnerText = latest.get(state.winnerSeat) ?? null;
        break;
      case "referee.summary.skipped":
        state.summary = { state: "skipped", reason: String(data.reason) };
        break;
      case "referee.summary.completed":
        state.summary = { state: "completed", text: String(data.text) };
        break;
      case "referee.summary.failed":
        state.summary = { state: "failed", reason: String(data.reason) };
        break;
      case "session.completed":
        state.status = "completed";
        break;
      case "session.resumed":
        // The run goes on: it is no longer failed until it fails again.
        state.status = "running";
        state.failure = null;
        break;
      case "session.failed":
        state.status = "failed";
        state.failure = { code: String(data.code), message: String(data.message) };
        break;
      default:
        break;
    }
  }
  return state;
}
