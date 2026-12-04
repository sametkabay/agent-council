import { publishBalance, streamZibbyAi, ZibbyAiError, type ZibbyRequest } from "@zibby-run/app-kit";
import type { CouncilProfile } from "@/core/config";
import type { ModelCallHooks, ModelClient, ModelRequest, ModelResponse } from "@/core/types";
import { buildPrompt, parseReply } from "./format.ts";
import { ProviderError } from "./client.ts";
import { resolveZibbyTextModel } from "./zibbyModels.ts";

const MAX_TOKENS = 4096;

export interface ZibbyModelOptions {
  profiles: readonly CouncilProfile[];
  seats: readonly string[];
  /** Per call. Default 240 s. */
  timeoutMs?: number;
  /** In-flight calls at once. Default 4. */
  concurrency?: number;
  /** Tests inject a fake stream; production uses `streamZibbyAi`. */
  stream?: typeof streamZibbyAi;
}

class Gate {
  private active = 0;
  private readonly waiting: Array<() => void> = [];
  constructor(private readonly limit: number) {}

  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.active >= this.limit) {
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    } else {
      this.active += 1;
    }
    try {
      return await task();
    } finally {
      const next = this.waiting.shift();
      if (next) next();
      else this.active -= 1;
    }
  }
}

function actionLabel(phase: ModelRequest["phase"]): string {
  switch (phase) {
    case "answer":
      return "council_answer";
    case "critique":
      return "council_critique";
    case "revise":
      return "council_revise";
    case "referee":
      return "council_referee";
  }
}

function buildPayload(request: ModelRequest, catalogId: string, zibbyProvider: "anthropic" | "openai"): Record<string, unknown> {
  const prompt = buildPrompt(request);
  if (zibbyProvider === "anthropic") {
    return {
      model: catalogId,
      max_tokens: MAX_TOKENS,
      system: prompt.system,
      messages: [{ role: "user", content: prompt.user }],
    };
  }
  return {
    model: catalogId,
    max_tokens: MAX_TOKENS,
    messages: [
      { role: "system", content: prompt.system },
      { role: "user", content: prompt.user },
    ],
  };
}

function formatZibbyError(error: ZibbyAiError): string {
  switch (error.code) {
    case "insufficient_credits":
      return "Not enough Zibby credits for this call.";
    case "session_cap_reached":
      return "This session hit the Zibby spending cap.";
    case "unauthenticated":
      return "Sign in on Zibby to use AI.";
    case "locked":
      return "Your Zibby account is on hold.";
    case "rate_limited":
      return "Too many AI calls just now. Try again in a moment.";
    case "unknown_model":
      return "That model is not available on Zibby.";
    default:
      return error.message || "The AI call failed.";
  }
}

function isRetryableZibby(code: ZibbyAiError["code"]): boolean {
  return code === "rate_limited" || code === "network" || code === "malformed_stream";
}

/**
 * Model client that talks to Zibby's `/api/ai` proxy. No visitor API key, no vault
 * material — credits are billed on the host. `src/core` stays unaware of Zibby.
 */
export function createZibbyModel(options: ZibbyModelOptions): ModelClient {
  const timeoutMs = options.timeoutMs ?? 240_000;
  const gate = new Gate(Math.max(1, options.concurrency ?? 4));
  const byId = new Map(options.profiles.map((profile) => [profile.id, profile]));
  const stream = options.stream ?? streamZibbyAi;

  const profileFor = (request: ModelRequest): CouncilProfile => {
    const id = request.seat === "hakem" ? request.hakemProfileId : options.seats[request.seat];
    const profile = id === undefined ? undefined : byId.get(id);
    if (!profile) throw new ProviderError("No model profile for this call", null, { retryable: false });
    return profile;
  };

  const send = async (request: ModelRequest, hooks: ModelCallHooks | undefined): Promise<ModelResponse> => {
    const profile = profileFor(request);
    const catalog = resolveZibbyTextModel(profile.model);
    const timeout = AbortSignal.timeout(profile.timeoutSec === undefined ? timeoutMs : profile.timeoutSec * 1000);
    const signal = AbortSignal.any([...(hooks?.signal ? [hooks.signal] : []), timeout]);
    const zibbyReq: ZibbyRequest = {
      action: actionLabel(request.phase),
      provider: catalog.zibbyProvider,
      model: catalog.id,
      payload: buildPayload(request, catalog.id, catalog.zibbyProvider),
    };
    try {
      const result = await stream(zibbyReq, {
        signal,
        onDelta: hooks?.onDelta
          ? (chunk) => {
              if (chunk !== "") hooks.onDelta!({ text: chunk });
            }
          : undefined,
      });
      if (result.terminal) publishBalance(result.terminal.balance_cr);
      const text = (result.text || "").trim();
      return parseReply(request, text);
    } catch (error) {
      if (error instanceof ProviderError) throw error;
      if (error instanceof Error && error.name === "AbortError") {
        if (hooks?.signal?.aborted) throw new ProviderError("Cancelled", null, { retryable: false });
        throw new ProviderError("Timed out", null);
      }
      if (error instanceof Error && error.name === "TimeoutError") {
        throw new ProviderError("Timed out", null);
      }
      if (error instanceof ZibbyAiError) {
        throw new ProviderError(formatZibbyError(error), error.status, {
          retryable: isRetryableZibby(error.code),
        });
      }
      const message = error instanceof Error ? error.message : String(error);
      throw new ProviderError(message, null);
    }
  };

  return { complete: (request, hooks) => gate.run(() => send(request, hooks)) };
}
