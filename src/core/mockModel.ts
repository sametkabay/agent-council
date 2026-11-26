import type { ModelClient, ModelRequest, ModelResponse } from "./types.ts";

function verdictFor(score: number): "accept" | "partial" | "reject" {
  if (score >= 9) return "accept";
  if (score >= 8) return "partial";
  return "reject";
}

/** Deterministic stand-in. It never calls a network and has no default referee model. */
export function createMockModel(seed: number): ModelClient {
  return {
    async complete(request: ModelRequest): Promise<ModelResponse> {
      if (request.phase === "answer") {
        return {
          text: `Answer seat ${request.seat} round ${request.round} seed ${seed}. ${request.question}`,
        };
      }
      if (request.phase === "score") {
        const scores = (request.targets ?? []).map((target, index) => ({
          targetLabel: target.label,
          score: 6 + ((seed + Number(request.seat) + target.seat + request.round + index) % 5),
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
      const slice = source.slice(0, Math.max(1, Math.floor(source.length * 0.2)));
      return { text: request.repair ? slice : `Summary: ${slice}` };
    },
  };
}
