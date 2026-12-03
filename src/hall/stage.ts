import type { RankedSeat } from "@/core/rank";
import type { LiveEvent, EventPhase } from "@/core/types";
import { classifyFailure, type FailureKind } from "./failureReason";
import { isCancelledCallMessage, isStoppedMessage } from "./stopped";

/**
 * What the hall shows, derived from `core` events alone. The scene never reads the engine:
 * it reads this state, and `reduceStage` is the only thing that changes it. A live run and a
 * replay feed the same reducer, so they draw the same hall.
 */

export type SeatStatus = "idle" | "writing" | "reading" | "done" | "failed";
export type PaperKind = "answer" | "critique" | "revision";
/** Where a seat's own paper is: nowhere yet, at the seat's place, or in the middle deck. */
export type PaperPlace = "none" | "home" | "deck";
export type StagePhase = "idle" | "answer" | "revise" | "critique" | "score" | "referee" | "done" | "failed";
export type RefereeState = "none" | "idle" | "writing" | "done" | "failed" | "skipped";

export interface DecisionTally {
  accept: number;
  partial: number;
  reject: number;
}

/** Why a seat's latest call failed: the kind and status the message names, and the call it was (for "Ayrıntı"). */
export interface SeatFailure {
  kind: FailureKind;
  status: number | null;
  call: string | null;
}

export interface SeatState {
  seat: number;
  status: SeatStatus;
  kind: PaperKind;
  paper: PaperPlace;
  /** The agent's glyph seal has been pressed on the paper. */
  sealed: boolean;
  /** 1 for the first answer, 2 and up after a revision. */
  version: number;
  /** Papers in the deck dealt in front of this seat (`×N−1`). 0 when there is none. */
  hand: number;
  handKind: "answers" | "notes";
  /** Reading progress. `k` stays 0 until the call returns: no progress is made up. */
  read: { k: number; m: number } | null;
  /** Next attempt number while a call is being retried. */
  retry: number | null;
  /** Tries allowed for the call in all (first try plus retries), from the latest `call.retry`. */
  retryOf: number | null;
  /** The seat's latest call failed and no retry has undone it. A failed seat is never "done". */
  failed: boolean;
  /**
   * The latest `call.failed`: it stays through a retry (the card says why it retries) and is cleared when the
   * seat's next answer lands. Null for a stopped call, which is not a failure to name.
   */
  failure: SeatFailure | null;
  /** Median score after the latest scoring. */
  score: number | null;
  tally: DecisionTally | null;
  /** Characters streamed so far, only when the adapter streams (`call.delta`). */
  typed: number | null;
  /** How long the seat's latest call took, as measured (`call.completed`). `null` while it runs or when the log has no time. */
  ms: number | null;
  /** Latest answer or revision this seat submitted. Shown on the seat's card. */
  text: string | null;
  /** The reply of the call in flight, as far as it has streamed. Empty when nothing streams. */
  stream: { phase: EventPhase | null; raw: string };
  /** What the model has thought so far for the call in flight, or the thought of its last call. */
  thought: string;
}

export type NoteKind =
  | "round"
  | "writing"
  | "revising"
  | "reading"
  | "phaseDone"
  | "scores"
  | "referee"
  | "refereeFailed"
  | "winner"
  | "seatFailed"
  | "seatError"
  | "sessionFailed";

/** One live-region announcement. Never token text: only phase changes and failures. */
export interface Note {
  id: number;
  kind: NoteKind;
  round?: number;
  seat?: number;
  median?: number;
  /** A `seatError` note: what the failed call was (its kind and status), named in the announcement. */
  failure?: { kind: FailureKind; status: number | null };
}

/**
 * The seat the others are waiting for (ui-ux-v4 §4.1, K-0019). It is set when exactly one seat of the
 * answer, revision or critique phase is still open: `since` is when the last of the others finished
 * (the phase's start when the seat was alone from the start). `epoch` keys it to that phase.
 */
export interface SlowWait {
  seat: number;
  since: number;
  epoch: string;
}

export interface StageState {
  count: number;
  rounds: number;
  round: number;
  phase: StagePhase;
  status: "idle" | "running" | "completed" | "failed";
  seats: SeatState[];
  deck: { count: number; labels: string[] | null; shuffles: number };
  /** Rises on every phase end: the gavel falls. */
  gavel: number;
  /** The round banner over the table. It opens with an answer or revise phase and closes when that phase ends. */
  banner: { id: number; round: number } | null;
  referee: RefereeState;
  ranking: RankedSeat[] | null;
  winnerSeat: number | null;
  failure: string | null;
  notes: Note[];
  /** The one seat the phase waits for, when only it is left. Null while two or more seats are open. */
  slow: SlowWait | null;
}

function seatState(seat: number): SeatState {
  return {
    seat,
    status: "idle",
    kind: "answer",
    paper: "none",
    sealed: false,
    version: 1,
    hand: 0,
    handKind: "answers",
    read: null,
    retry: null,
    retryOf: null,
    failed: false,
    failure: null,
    score: null,
    tally: null,
    typed: null,
    ms: null,
    text: null,
    stream: { phase: null, raw: "" },
    thought: "",
  };
}

const NO_STREAM = { phase: null, raw: "" } as const;

/**
 * The part of a streamed reply that belongs on the card. An answer is shown as it comes. A
 * revision starts with its decisions (JSON) and only then the answer, after an `ANSWER` line, so
 * nothing shows until that line has arrived. Scores (a critique) are JSON and never shown.
 */
export function streamedAnswer(stream: SeatState["stream"]): string {
  if (stream.phase === "answer") return stream.raw;
  if (stream.phase !== "revise") return "";
  const marker = stream.raw.match(/^\s*ANSWER\s*:?\s*$/m);
  if (marker?.index !== undefined) return stream.raw.slice(marker.index + marker[0].length).replace(/^\s+/, "");
  return stream.raw.trimStart().startsWith("DECISIONS") || stream.raw.includes("[") ? "" : stream.raw;
}

export function initialStage(count: number, rounds = 2): StageState {
  return {
    count,
    rounds,
    round: 1,
    phase: "idle",
    status: "idle",
    seats: Array.from({ length: count }, (_, seat) => seatState(seat)),
    deck: { count: 0, labels: null, shuffles: 0 },
    gavel: 0,
    banner: null,
    referee: "none",
    ranking: null,
    winnerSeat: null,
    failure: null,
    notes: [],
    slow: null,
  };
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function alive(state: StageState): number {
  return state.seats.filter((seat) => !seat.failed).length;
}

function mapSeats(state: StageState, change: (seat: SeatState) => SeatState): StageState {
  return { ...state, seats: state.seats.map((seat) => (seat.failed ? seat : change(seat))) };
}

function mapSeat(state: StageState, index: number, change: (seat: SeatState) => SeatState): StageState {
  return { ...state, seats: state.seats.map((seat) => (seat.seat === index ? change(seat) : seat)) };
}

function note(state: StageState, entry: Omit<Note, "id">): StageState {
  const id = (state.notes.at(-1)?.id ?? 0) + 1;
  return { ...state, notes: [...state.notes, { id, ...entry }].slice(-40) };
}

function tallyOf(decisions: unknown): DecisionTally {
  const tally: DecisionTally = { accept: 0, partial: 0, reject: 0 };
  if (!Array.isArray(decisions)) return tally;
  for (const item of decisions) {
    const verdict = record(item).verdict;
    if (verdict === "accept" || verdict === "partial" || verdict === "reject") tally[verdict] += 1;
  }
  return tally;
}

function labelsOf(data: Record<string, unknown>): string[] | null {
  if (!Array.isArray(data.labels)) return null;
  const labels = data.labels.flatMap((item) => {
    const label = record(item).label;
    return typeof label === "string" ? [label] : [];
  });
  return labels.length > 0 ? [...labels].sort() : null;
}

function startWriting(state: StageState, event: LiveEvent, phase: "answer" | "revise"): StageState {
  const round = event.round ?? state.round;
  const dealt = phase === "revise" ? Math.max(0, alive(state) - 1) : 0;
  let next: StageState = {
    ...state,
    status: "running",
    phase,
    round,
    // The round number keys the banner: one banner per round, even after an earlier one closed.
    banner: { id: round, round },
  };
  next = mapSeats(next, (seat) => ({
    ...seat,
    status: "writing",
    kind: phase === "answer" ? "answer" : "revision",
    paper: "home",
    sealed: false,
    hand: dealt,
    handKind: "notes",
    read: null,
    retry: null,
    retryOf: null,
    failure: null,
    tally: null,
    typed: null,
    ms: null,
    stream: NO_STREAM,
    thought: "",
  }));
  next = { ...next, deck: { ...next.deck, count: 0 } };
  return note(next, { kind: phase === "answer" ? "writing" : "revising", round });
}

function startReading(state: StageState, event: LiveEvent): StageState {
  const round = event.round ?? state.round;
  const readers = alive(state);
  const labels = labelsOf(event.data);
  let next: StageState = {
    ...state,
    phase: "critique",
    round,
    deck: { count: readers, labels, shuffles: state.deck.shuffles + 1 },
  };
  next = mapSeats(next, (seat) => ({
    ...seat,
    status: "reading",
    hand: Math.max(0, readers - 1),
    handKind: "answers",
    read: { k: 0, m: Math.max(0, readers - 1) },
    retry: null,
    retryOf: null,
    failure: null,
    typed: null,
    ms: null,
    stream: NO_STREAM,
    thought: "",
  }));
  return note(next, { kind: "reading", round });
}

function submit(state: StageState, event: LiveEvent): StageState {
  if (typeof event.seat !== "number") return state;
  const kind: PaperKind =
    event.type === "answer.submitted" ? "answer" : event.type === "critique.submitted" ? "critique" : "revision";
  return mapSeat(state, event.seat, (seat) => ({
    ...seat,
    status: "done",
    kind,
    paper: "home",
    sealed: true,
    hand: 0,
    version: kind === "revision" ? seat.version + 1 : seat.version,
    read: kind === "critique" && seat.read ? { k: seat.read.m, m: seat.read.m } : seat.read,
    tally: kind === "revision" ? tallyOf(event.data.decisions) : seat.tally,
    text: kind !== "critique" && typeof event.data.text === "string" ? event.data.text : seat.text,
    stream: NO_STREAM,
    retry: null,
    retryOf: null,
    failure: null,
  }));
}

function endPhase(state: StageState, phase: EventPhase | null): StageState {
  if (phase === "score" || phase === null) return state;
  const collected = mapSeats(state, (seat) => ({ ...seat, paper: "deck", hand: 0 }));
  // The banner belongs to the phase it opened: a seek or a remount must not play it over later cards.
  const banner = phase === "answer" || phase === "revise" ? null : state.banner;
  const next = { ...collected, banner, gavel: state.gavel + 1, deck: { ...state.deck, count: alive(state) } };
  return note(next, { kind: "phaseDone", round: state.round });
}

function scored(state: StageState, event: LiveEvent): StageState {
  const table = Array.isArray(event.data.table) ? (event.data.table as RankedSeat[]) : [];
  let next: StageState = { ...state, phase: "score" };
  for (const row of table) {
    if (typeof row.seat === "number") next = mapSeat(next, row.seat, (seat) => ({ ...seat, score: row.median }));
  }
  return note(next, { kind: "scores", round: event.round ?? state.round });
}

function finalRanking(state: StageState, event: LiveEvent): StageState {
  const ranking = Array.isArray(event.data.ranking) ? (event.data.ranking as RankedSeat[]) : [];
  const winner = typeof event.data.winnerSeat === "number" ? event.data.winnerSeat : null;
  const best = ranking.find((row) => row.seat === winner);
  let next: StageState = {
    ...state,
    ranking,
    winnerSeat: winner,
    deck: { ...state.deck, count: 0 },
  };
  next = {
    ...next,
    seats: next.seats.map((seat) => ({
      ...seat,
      paper: seat.seat === winner ? "home" : "none",
      hand: 0,
      status: seat.failed ? "failed" : "done",
    })),
  };
  return note(next, {
    kind: "winner",
    ...(winner === null ? {} : { seat: winner }),
    ...(best === undefined ? {} : { median: best.median }),
  });
}

/**
 * The seat the phase waits for: the only one still open (not done, not failed) in an answer, revision or
 * critique phase. `since` keeps the moment it was set for as long as the same seat is alone in the same phase.
 */
function slowWait(state: StageState, previous: SlowWait | null, ts: number): SlowWait | null {
  if (state.phase !== "answer" && state.phase !== "revise" && state.phase !== "critique") return null;
  const open = state.seats.filter((seat) => !seat.failed && seat.status !== "done");
  if (open.length !== 1) return null;
  const seat = open[0]!.seat;
  const epoch = `${state.round}:${state.phase}`;
  if (previous && previous.seat === seat && previous.epoch === epoch) return previous;
  return { seat, since: ts, epoch };
}

/** Applies one event. Events that do not change the hall return the same state. */
export function reduceStage(state: StageState, event: LiveEvent): StageState {
  const next = applyEvent(state, event);
  if (next === state) return state;
  return { ...next, slow: slowWait(next, next.slow, event.ts) };
}

function applyEvent(state: StageState, event: LiveEvent): StageState {
  switch (event.type) {
    case "session.created": {
      const config = record(event.data.config);
      const count = typeof config.agentCount === "number" ? config.agentCount : state.count;
      const rounds = typeof config.rounds === "number" ? config.rounds : state.rounds;
      const base = initialStage(count, rounds);
      return { ...base, referee: config.hakemProfileId ? "idle" : "none" };
    }
    case "session.started":
      return { ...state, status: "running" };
    case "phase.started":
      if (event.phase === "answer" || event.phase === "revise") return startWriting(state, event, event.phase);
      if (event.phase === "critique") return startReading(state, event);
      return state;
    case "phase.completed":
      return endPhase(state, event.phase);
    case "answer.submitted":
    case "critique.submitted":
    case "revision.submitted":
      return submit(state, event);
    case "scores.computed":
      return scored(state, event);
    case "ranking.final":
      return finalRanking(state, event);
    case "referee.summary.started":
      return { ...state, phase: "referee", referee: "writing" };
    case "referee.summary.completed":
      return note({ ...state, referee: "done" }, { kind: "referee" });
    case "referee.summary.failed":
      return note({ ...state, referee: "failed" }, { kind: "refereeFailed" });
    case "referee.summary.skipped":
      // "no_model" means the session never had a referee: the hall keeps saying so.
      if (state.referee === "none" || event.data.reason === "no_model") return { ...state, referee: "none" };
      return { ...state, referee: "skipped" };
    case "call.started":
      // A new attempt starts from nothing: what an earlier one streamed is not part of it.
      if (typeof event.seat !== "number") return state;
      return mapSeat(state, event.seat, (seat) => ({ ...seat, stream: NO_STREAM, thought: "", typed: null, ms: null }));
    case "call.delta": {
      if (typeof event.seat !== "number") return state;
      const text = typeof event.data.text === "string" ? event.data.text : "";
      const reasoning = typeof event.data.reasoning === "string" ? event.data.reasoning : "";
      const size = typeof event.data.chars === "number" ? event.data.chars : text.length;
      return mapSeat(state, event.seat, (seat) => ({
        ...seat,
        typed: (seat.typed ?? 0) + size,
        stream: text === "" ? seat.stream : { phase: event.phase, raw: seat.stream.raw + text },
        thought: seat.thought + reasoning,
      }));
    }
    case "call.completed": {
      if (typeof event.seat !== "number") return state;
      // A recording keeps the thought on the completed call: it is what a replay shows.
      const reasoning = typeof event.data.reasoning === "string" ? event.data.reasoning : null;
      // The measured time of the call. A missing or zero one is not a time: the card says "—", never "0 ms".
      const latency = event.data.latencyMs;
      const ms = typeof latency === "number" && Number.isFinite(latency) && latency > 0 ? latency : null;
      return mapSeat(state, event.seat, (seat) => ({ ...seat, ms, thought: reasoning ?? seat.thought }));
    }
    case "call.retry":
      if (typeof event.seat !== "number") return state;
      return mapSeat(state, event.seat, (seat) => ({
        ...seat,
        failed: false,
        status: seat.status === "failed" ? "writing" : seat.status,
        retry: typeof event.data.next === "number" ? event.data.next : (event.att ?? 0) + 1,
        retryOf: typeof event.data.of === "number" ? event.data.of : null,
      }));
    case "call.failed": {
      if (typeof event.seat !== "number") return state;
      // A call cut short keeps the reply it had streamed, so the card still shows it under "Stopped".
      const partial = typeof event.data.partialText === "string" ? event.data.partialText : "";
      const partialThought = typeof event.data.partialReasoning === "string" ? event.data.partialReasoning : "";
      const message = typeof event.data.message === "string" ? event.data.message : "";
      // A stop is not a failure: the seat says "Stopped" and nothing is announced as an error.
      const stopped = isCancelledCallMessage(message) || isStoppedMessage(message);
      const reason = classifyFailure(message);
      const failure: SeatFailure | null = stopped ? null : { kind: reason.kind, status: reason.status, call: event.call };
      let next = mapSeat(state, event.seat, (seat) => ({
        ...seat,
        failed: true,
        failure,
        status: "failed",
        stream: partial === "" ? seat.stream : { phase: event.phase, raw: partial },
        thought: partialThought === "" ? seat.thought : partialThought,
      }));
      // The error is announced when it happens, not when the session gives up (ui-ux-v4 §4.1).
      if (!stopped) next = note(next, { kind: "seatError", seat: event.seat, failure: { kind: reason.kind, status: reason.status } });
      return next;
    }
    case "session.completed":
      return { ...state, status: "completed", phase: "done", banner: null };
    case "session.resumed": {
      // The run picks up where it stopped: seats that gave up are asked again, finished ones stay finished.
      const phase = event.phase;
      const waiting: SeatState["status"] = phase === "critique" ? "reading" : "writing";
      const next: StageState = {
        ...state,
        status: "running",
        phase: phase ?? "idle",
        banner: null,
        failure: null,
      };
      // Not `mapSeats`: that one leaves failed seats alone, and these are the ones to wake.
      const seats = next.seats.map((seat) =>
        seat.failed
          ? { ...seat, status: waiting, failed: false, failure: null, retry: null, retryOf: null, typed: null, ms: null, stream: NO_STREAM, thought: "" }
          : seat,
      );
      return { ...next, seats };
    }
    case "session.failed": {
      let next: StageState = {
        ...state,
        status: "failed",
        phase: "failed",
        banner: null,
        failure: typeof event.data.message === "string" ? event.data.message : "failed",
      };
      // A seat whose last attempt failed is only announced now, once no retry can undo it.
      for (const seat of state.seats) if (seat.failed) next = note(next, { kind: "seatFailed", seat: seat.seat });
      return note(next, { kind: "sessionFailed" });
    }
    default:
      return state;
  }
}

export function reduceAll(events: readonly LiveEvent[], count = 3): StageState {
  return events.reduce(reduceStage, initialStage(count));
}
