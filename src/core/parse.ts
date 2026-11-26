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
    const parsed: unknown = JSON.parse(match[0]);
    return Array.isArray(parsed) ? parsed : [];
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
