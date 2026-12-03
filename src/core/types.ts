export const LIMITS = {
  minAgents: 2,
  maxAgents: 6,
  defaultAgents: 3,
  minRounds: 2,
  maxRounds: 4,
  defaultRounds: 2,
  summarizeOverChars: 2400,
} as const;

/** Phases that call a model. One call id is `<phase>.<round>.<seat>`. */
export type Phase = "answer" | "critique" | "revise" | "referee";

/** Phases an event can belong to. `score` is code-only (tally), it never calls a model. */
export type EventPhase = Phase | "score";

export type Verdict = "accept" | "partial" | "reject";

export interface LabelledSeat {
  seat: number;
  label: string;
}

export interface Critique {
  fromSeat: number;
  fromLabel: string;
  score: number;
  issue: string;
}

export interface ScoreVote {
  targetLabel: string;
  score: number;
  issue: string;
}

export interface CritiqueDecision {
  targetLabel: string;
  verdict: Verdict;
  reason: string;
}

export interface ModelRequest {
  phase: Phase;
  round: number;
  seat: number | "hakem";
  question: string;
  prompt: string;
  previousText?: string;
  targets?: LabelledSeat[];
  critiques?: Critique[];
  ownLabel?: string;
  sourceText?: string;
  repair?: boolean;
  repairReason?: string;
  hakemProfileId?: string;
}

/** Token counts a provider reported for one call. A field the provider did not report is absent. */
export interface ModelUsage {
  input?: number;
  output?: number;
  total?: number;
}

export interface ModelResponse {
  text: string;
  /** What the provider said the call cost in tokens. Absent when it reported nothing. */
  usage?: ModelUsage;
  /** What the model thought before it answered (a reasoning model's stream). Never part of `text`. */
  reasoning?: string;
  scores?: ScoreVote[];
  decisions?: CritiqueDecision[];
}

/** One piece of a streamed reply. Already scrubbed of the keys the client knows. */
export interface ModelDelta {
  text?: string;
  reasoning?: string;
}

export interface ModelCallHooks {
  /** Called for every streamed piece, in order. A client that does not stream never calls it. */
  onDelta?: (delta: ModelDelta) => void;
  /** Cuts the call short. A streaming client closes the connection. */
  signal?: AbortSignal;
}

export interface ModelClient {
  complete(request: ModelRequest, hooks?: ModelCallHooks): Promise<ModelResponse>;
}

export type EventClass = "core" | "trace";
export type EventLevel = "debug" | "info" | "warn" | "error";

/** M1 catalog (analiz §8.2). `call.delta` is emitted by streaming clients; `call.raw|stderr` are reserved trace types. */
export type EventType =
  | "session.created"
  | "session.started"
  | "session.completed"
  | "session.failed"
  | "session.resumed"
  | "phase.started"
  | "phase.completed"
  | "call.started"
  | "call.completed"
  | "call.failed"
  | "call.retry"
  | "call.delta"
  | "call.raw"
  | "call.stderr"
  | "parse.succeeded"
  | "parse.failed"
  | "parse.repair"
  | "answer.submitted"
  | "critique.submitted"
  | "revision.submitted"
  | "scores.computed"
  | "ranking.final"
  | "referee.summary.started"
  | "referee.summary.completed"
  | "referee.summary.failed"
  | "referee.summary.skipped"
  | "log";

/** Event envelope v1 (analiz §8.1). `seq` is the only source of order. */
export interface CouncilEvent {
  v: 1;
  /** Session id (ULID). */
  sid: string;
  seq: number;
  /** Wall clock, epoch ms. */
  ts: number;
  /** Monotonic ms since the session started. */
  t: number;
  type: EventType;
  cls: EventClass;
  lvl: EventLevel;
  round: number | null;
  phase: EventPhase | null;
  seat: number | "hakem" | null;
  /** `<phase>.<round>.<seat>` for events that belong to one model call. */
  call: string | null;
  /** Attempt number of that call (retries and parse repairs count). */
  att: number | null;
  /** `seq` of the event that caused this one. */
  parent: number | null;
  data: Record<string, unknown>;
}

/** An event that happened but has no place in the log yet: no `seq`, no `parent`. */
export type LiveEvent = Omit<CouncilEvent, "seq" | "parent">;

export interface CouncilConfig {
  question: string;
  /** 2–6, default 3. */
  agentCount?: number;
  /** 2–4, default 2. */
  rounds?: number;
  seed: number;
  /** User-selected referee profile. `null` means no summary. There is no default model. */
  hakemProfileId: string | null;
  summarizeOverChars?: number;
}
