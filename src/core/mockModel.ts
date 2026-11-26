import type { ModelClient, ModelRequest, ModelResponse } from "./types.ts";

function verdictFor(score: number): "accept" | "partial" | "reject" {
  if (score >= 9) return "accept";
  if (score >= 8) return "partial";
  return "reject";
}

/** Neutral names: an answer must not reveal which seat wrote it. */
const VOICES = ["amber", "birch", "cedar", "dune", "ember", "fjord"] as const;

function voiceFor(seed: number, seat: number): string {
  return VOICES[(Math.abs(seed) + seat) % VOICES.length] ?? "amber";
}

/** The first `max` characters, cut back to a word boundary when that leaves something. */
function wordSlice(text: string, max: number): string {
  if (text.length <= max || /\s/.test(text.charAt(max))) return text.slice(0, max).trimEnd();
  const cut = text.slice(0, max).replace(/\s+\S*$/, "");
  return (cut === "" ? text.slice(0, max) : cut).trimEnd();
}

/** Deterministic stand-in. It never calls a network and has no default referee model. */
export function createMockModel(seed: number): ModelClient {
  return {
    async complete(request: ModelRequest): Promise<ModelResponse> {
      const seat = request.seat === "hakem" ? -1 : request.seat;
      if (request.phase === "answer") {
        return {
          text: `Answer ${voiceFor(seed, seat)} in round ${request.round}, seed ${seed}. ${request.question}`,
        };
      }
      if (request.phase === "critique") {
        const scores = (request.targets ?? []).map((target, index) => ({
          targetLabel: target.label,
          score: 6 + ((seed + seat + target.seat + request.round + index) % 5),
          issue: `Clarify claim ${index + 1} on ${target.label}`,
        }));
        return { text: JSON.stringify(scores), scores };
      }
      if (request.phase === "revise") {
        const decisions = (request.critiques ?? []).map((critique) => ({
          targetLabel: critique.fromLabel,
          verdict: verdictFor(critique.score),
          reason:
            critique.score >= 8
              ? "The critique is specific enough to apply"
              : "The critique does not change the claim",
        }));
        const text = `${request.previousText ?? ""}\nRevised round ${request.round}.`.trim();
        return { text, decisions };
      }
      const source = request.sourceText ?? "";
      const slice = wordSlice(source, Math.max(1, Math.floor(source.length * 0.2)));
      return { text: request.repair ? slice : `Summary: ${slice}` };
    },
  };
}
