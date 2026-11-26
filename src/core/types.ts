export const LIMITS = {
  minAgents: 2,
  maxAgents: 6,
  defaultAgents: 3,
  minRounds: 2,
  maxRounds: 4,
  defaultRounds: 2,
  summarizeOverChars: 2400,
} as const;

export type Phase = "answer" | "revise" | "score" | "summarize";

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

export interface ModelResponse {
  text: string;
  scores?: ScoreVote[];
  decisions?: CritiqueDecision[];
}

export interface ModelClient {
  complete(request: ModelRequest): Promise<ModelResponse>;
}

export interface CouncilEvent {
  v: 1;
  seq: number;
  t: number;
  type: string;
  round: number | null;
  phase: Phase | null;
  seat: number | "hakem" | null;
  data: Record<string, unknown>;
}

export interface CouncilConfig {
  question: string;
  agentCount: number;
  rounds: number;
  seed: number;
  /** User-selected referee profile. `null` means no summary. There is no default model. */
  hakemProfileId: string | null;
  summarizeOverChars?: number;
}
