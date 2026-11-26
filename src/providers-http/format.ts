import type { CritiqueDecision, ModelRequest, ModelResponse, ScoreVote, Verdict } from "../core/types.ts";

const COUNCIL_SYSTEM =
  "You are one member of a council of AI agents. Be accurate and concise. Follow the requested output format exactly.";
const REFEREE_SYSTEM =
  "You shorten a text. You never add facts, numbers or dates that are not in the text. Reply with the shortened text only, as plain text, with no preamble.";

const CRITIQUE_FORMAT =
  'Reply with only a JSON array, one entry per label: [{"targetLabel":"B","score":7,"issue":"what is weak"}]. The score is an integer from 1 to 10.';
const REVISE_FORMAT = [
  "Reply in exactly this form:",
  "DECISIONS",
  '[{"targetLabel":"B","verdict":"accept","reason":"why"}]',
  "ANSWER",
  "<your full revised answer in Markdown>",
  "The verdict is accept, partial or reject. Give one decision for every critique.",
].join("\n");
const ANSWER_FORMAT = "Write your answer in Markdown.";

export interface Prompt {
  system: string;
  user: string;
}

export function buildPrompt(request: ModelRequest): Prompt {
  if (request.phase === "referee") return { system: REFEREE_SYSTEM, user: request.prompt };
  const format =
    request.phase === "critique"
      ? CRITIQUE_FORMAT
      : request.phase === "revise"
        ? REVISE_FORMAT
        : ANSWER_FORMAT;
  return { system: COUNCIL_SYSTEM, user: `${request.prompt}\n\n${format}` };
}

/** First JSON array in a reply, fenced or bare. `null` when there is none that parses. */
export function extractJsonArray(raw: string): { items: unknown[]; start: number; end: number } | null {
  const first = raw.indexOf("[");
  const last = raw.lastIndexOf("]");
  if (first < 0 || last <= first) return null;
  try {
    const items = JSON.parse(raw.slice(first, last + 1)) as unknown;
    return Array.isArray(items) ? { items, start: first, end: last + 1 } : null;
  } catch {
    return null;
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function scoresOf(items: unknown[]): ScoreVote[] {
  const votes: ScoreVote[] = [];
  for (const item of items) {
    const row = asRecord(item);
    if (typeof row.targetLabel !== "string" || typeof row.score !== "number") continue;
    votes.push({
      targetLabel: row.targetLabel,
      score: row.score,
      issue: typeof row.issue === "string" ? row.issue : "",
    });
  }
  return votes;
}

const VERDICTS = new Set(["accept", "partial", "reject"]);

function decisionsOf(items: unknown[]): CritiqueDecision[] {
  const decisions: CritiqueDecision[] = [];
  for (const item of items) {
    const row = asRecord(item);
    if (typeof row.targetLabel !== "string" || typeof row.reason !== "string") continue;
    if (typeof row.verdict !== "string" || !VERDICTS.has(row.verdict)) continue;
    decisions.push({
      targetLabel: row.targetLabel,
      verdict: row.verdict as Verdict,
      reason: row.reason,
    });
  }
  return decisions;
}

/** Splits a revision reply into decisions and the answer. A reply without markers is all answer. */
function parseRevision(raw: string): ModelResponse {
  const marker = raw.match(/^\s*ANSWER\s*:?\s*$/m);
  if (marker?.index !== undefined) {
    const head = raw.slice(0, marker.index);
    const answer = raw.slice(marker.index + marker[0].length).trim();
    const found = extractJsonArray(head);
    return { text: answer, ...(found ? { decisions: decisionsOf(found.items) } : {}) };
  }
  const found = extractJsonArray(raw);
  if (!found) return { text: raw.trim() };
  const rest = `${raw.slice(0, found.start)}${raw.slice(found.end)}`.replace(/^\s*DECISIONS\s*:?\s*$/m, "");
  return { text: rest.replace(/```(?:json)?/g, "").trim(), decisions: decisionsOf(found.items) };
}

/** Turns a raw model reply into the `ModelResponse` the engine expects for that phase. */
export function parseReply(request: ModelRequest, raw: string): ModelResponse {
  if (request.phase === "critique") {
    const found = extractJsonArray(raw);
    return { text: raw, ...(found ? { scores: scoresOf(found.items) } : {}) };
  }
  if (request.phase === "revise") return parseRevision(raw);
  return { text: raw.trim() };
}
