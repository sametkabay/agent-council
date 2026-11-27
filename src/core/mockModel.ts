import type { ModelCallHooks, ModelClient, ModelRequest, ModelResponse } from "./types.ts";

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

export interface MockStreamOptions {
  /** Characters per streamed piece. Default 12. */
  chunkChars?: number;
  /** Wait before each piece, ms. Default 0. */
  delayMs?: number;
  /** A thought streamed before the answer (a reasoning model). Left out of the reply text. */
  reasoning?: string;
}

function pieces(text: string, size: number): string[] {
  const out: string[] = [];
  for (let at = 0; at < text.length; at += size) out.push(text.slice(at, at + size));
  return out;
}

function pause(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error("aborted"));
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(new Error("aborted"));
      },
      { once: true },
    );
  });
}

/**
 * Deterministic stand-in. It never calls a network and has no default referee model. With `stream`
 * it also reports its reply in pieces to `hooks.onDelta`, like a streaming provider: the reply
 * itself is the same.
 */
export function createMockModel(seed: number, stream?: MockStreamOptions): ModelClient {
  const reply = async (request: ModelRequest): Promise<ModelResponse> => {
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
  };
  return {
    async complete(request: ModelRequest, hooks?: ModelCallHooks): Promise<ModelResponse> {
      const response = await reply(request);
      if (stream === undefined || hooks?.onDelta === undefined) return response;
      const size = Math.max(1, stream.chunkChars ?? 12);
      const wait = stream.delayMs ?? 0;
      const send = async (kind: "text" | "reasoning", chunks: string[]) => {
        for (const chunk of chunks) {
          if (wait > 0) await pause(wait, hooks.signal);
          else if (hooks.signal?.aborted) throw new Error("aborted");
          hooks.onDelta?.(kind === "text" ? { text: chunk } : { reasoning: chunk });
        }
      };
      if (stream.reasoning !== undefined && stream.reasoning !== "") await send("reasoning", pieces(stream.reasoning, size));
      await send("text", pieces(response.text, size));
      return stream.reasoning === undefined || stream.reasoning === "" ? response : { ...response, reasoning: stream.reasoning };
    },
  };
}
