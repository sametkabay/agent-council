import type { CritiqueDecision, ModelResponse, ScoreVote, Verdict } from "./types.ts";

const VERDICTS = new Set<Verdict>(["accept", "partial", "reject"]);

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function parseArray(text: string): unknown[] {
  const match = text.match(/\[[\s\S]*\]/);
  if (!match) return [];
  try {
    return JSON.parse(match[0]) as unknown[];
  } catch {
    return [];
  }
}

export function clampScore(score: number): number | null {
  if (!Number.isFinite(score)) return null;
  return Math.min(10, Math.max(1, Math.round(score)));
}

export function readScores(response: ModelResponse): ScoreVote[] {
  const source = response.scores ?? scoresFromText(response.text);
  const votes: ScoreVote[] = [];
  for (const item of source) {
    if (!item.targetLabel.trim()) continue;
    votes.push({
      targetLabel: item.targetLabel.trim(),
      score: item.score,
      issue: item.issue.trim(),
    });
  }
  return votes;
}

function scoresFromText(text: string): ScoreVote[] {
  const votes: ScoreVote[] = [];
  for (const item of parseArray(text)) {
    const row = asRecord(item);
    if (!row || typeof row.targetLabel !== "string" || typeof row.score !== "number") continue;
    votes.push({
      targetLabel: row.targetLabel,
      score: row.score,
      issue: typeof row.issue === "string" ? row.issue : "",
    });
  }
  return votes;
}

export function readDecisions(response: ModelResponse): CritiqueDecision[] {
  const source = response.decisions ?? decisionsFromText(response.text);
  const decisions: CritiqueDecision[] = [];
  for (const item of source) {
    if (!VERDICTS.has(item.verdict)) continue;
    if (!item.targetLabel.trim() || !item.reason.trim()) continue;
    decisions.push({
      targetLabel: item.targetLabel.trim(),
      verdict: item.verdict,
      reason: item.reason.trim(),
    });
  }
  return decisions;
}

function decisionsFromText(text: string): CritiqueDecision[] {
  const decisions: CritiqueDecision[] = [];
  for (const item of parseArray(text)) {
    const row = asRecord(item);
    if (!row || typeof row.targetLabel !== "string" || typeof row.reason !== "string") continue;
    if (typeof row.verdict !== "string" || !VERDICTS.has(row.verdict as Verdict)) continue;
    decisions.push({
      targetLabel: row.targetLabel,
      verdict: row.verdict as Verdict,
      reason: row.reason,
    });
  }
  return decisions;
}

export interface DecisionCheck {
  /** One decision per expected label, in the order the critiques arrived. */
  decisions: CritiqueDecision[];
  issues: string[];
}

/** Every critique needs accept|partial|reject plus a reason. Anything missing is an issue. */
export function checkDecisions(
  response: ModelResponse,
  expectedLabels: readonly string[],
): DecisionCheck {
  const byLabel = new Map<string, CritiqueDecision>();
  for (const decision of readDecisions(response)) {
    if (!byLabel.has(decision.targetLabel)) byLabel.set(decision.targetLabel, decision);
  }
  const decisions: CritiqueDecision[] = [];
  const issues: string[] = [];
  for (const label of expectedLabels) {
    const found = byLabel.get(label);
    if (found) decisions.push(found);
    else issues.push(`missing_decision:${label}`);
  }
  return { decisions, issues };
}

export interface ScoreCheck {
  votes: ScoreVote[];
  issues: string[];
}

/** Keeps valid votes for other labels. Self, unknown, duplicate and non-finite rows become issues. */
export function checkScores(
  response: ModelResponse,
  ownLabel: string,
  targetLabels: readonly string[],
): ScoreCheck {
  const votes: ScoreVote[] = [];
  const issues: string[] = [];
  const seen = new Set<string>();
  for (const vote of readScores(response)) {
    if (vote.targetLabel === ownLabel) {
      issues.push(`self:${vote.targetLabel}`);
    } else if (!targetLabels.includes(vote.targetLabel)) {
      issues.push(`unknown_label:${vote.targetLabel}`);
    } else if (seen.has(vote.targetLabel)) {
      issues.push(`duplicate:${vote.targetLabel}`);
    } else {
      const score = clampScore(vote.score);
      if (score === null) {
        issues.push(`bad_score:${vote.targetLabel}`);
      } else {
        seen.add(vote.targetLabel);
        votes.push({ targetLabel: vote.targetLabel, score, issue: vote.issue });
      }
    }
  }
  for (const label of targetLabels) {
    if (!seen.has(label)) issues.push(`missing_score:${label}`);
  }
  return { votes, issues };
}
