import { ZibbyAiError, type ZibbyRequest, type ZibbyResult, type ZibbyStreamOptions } from "@zibby-run/app-kit";
import { createMockStream } from "@zibby-run/app-kit/mock";

function userText(request: ZibbyRequest): string {
  const messages = request.payload?.messages;
  if (!Array.isArray(messages)) return "";
  const user = messages.find((m) => m && typeof m === "object" && (m as { role?: string }).role === "user");
  return typeof (user as { content?: unknown } | undefined)?.content === "string"
    ? ((user as { content: string }).content)
    : "";
}

type BreakState = {
  broken: boolean;
  answers: number;
  /** Optional provider-style message; default names a missing model and a fake key for redaction. */
  message?: string;
  /** When set, only this catalog model id fails (stable seat targeting). */
  onlyModel?: string;
};

type DelayMap = Record<string, number>;

/** Gated first-round answer stream for streaming / stop e2e (window.__zibbyStreamGate). */
type StreamGate = {
  gate: number;
  calls: number;
  /**
   * When set with holdOthers, only this catalog model id is allowed to finish;
   * other first-round answers stop after a partial body and wait for abort.
   */
  finishModel?: string;
  holdOthers?: boolean;
};

type MockHooks = {
  __zibbyCouncilBreak?: BreakState;
  /** Per catalog model id → ms to wait before the canned stream (seat-timing / long-thinking). */
  __zibbySeatDelays?: DelayMap;
  /** Optional override for the canned answer body; return undefined to use the default. */
  __zibbyCannedAnswer?: (request: ZibbyRequest) => string | undefined;
  /** Optional stage gate for first-round answers (streaming / reader-stop e2e). */
  __zibbyStreamGate?: StreamGate;
};

function hooks(): MockHooks {
  return window as unknown as MockHooks;
}

function breakState(): BreakState | undefined {
  return hooks().__zibbyCouncilBreak;
}

function streamGate(): StreamGate | undefined {
  return hooks().__zibbyStreamGate;
}

function modelId(request: ZibbyRequest): string {
  if (typeof request.model === "string" && request.model !== "") return request.model;
  const payload = request.payload;
  if (payload && typeof payload === "object" && typeof (payload as { model?: unknown }).model === "string") {
    return (payload as { model: string }).model;
  }
  return "";
}

async function applySeatDelay(request: ZibbyRequest): Promise<void> {
  const ms = hooks().__zibbySeatDelays?.[modelId(request)] ?? 0;
  if (ms > 0) await new Promise((resolve) => setTimeout(resolve, ms));
}

function isFirstRoundAnswer(request: ZibbyRequest): boolean {
  const user = userText(request);
  return request.action === "council_answer" || user.includes("Write your own answer");
}

const STAGED_ANSWER = [
  "Close the street ",
  "on weekends ",
  "and review it ",
  "after a season.",
] as const;

/**
 * Emit a first-round answer in stages released by `window.__zibbyStreamGate.gate`.
 * Stage 0 waits; releasing to 1+ emits content pieces (kit has no separate reasoning channel).
 */
async function gatedAnswerStream(
  request: ZibbyRequest,
  options: ZibbyStreamOptions,
): Promise<ZibbyResult> {
  const gate = streamGate()!;
  gate.calls += 1;
  const callId = gate.calls;
  const signal = options.signal;
  const wait = async (until: number) => {
    while (gate.gate < until) {
      if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
      await new Promise((resolve) => setTimeout(resolve, 15));
    }
  };

  const mayFinish = !gate.holdOthers || !gate.finishModel || modelId(request) === gate.finishModel;
  // Partial hold for stop e2e: non-finishing seats wait on abort after three pieces.
  const lastStage = mayFinish ? STAGED_ANSWER.length : STAGED_ANSWER.length - 1;
  let text = "";
  for (let stage = 0; stage < lastStage; stage += 1) {
    await wait(stage + 1);
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    const piece = STAGED_ANSWER[stage]!;
    text += piece;
    options.onDelta?.(piece);
  }

  if (!mayFinish) {
    await new Promise<void>((_resolve, reject) => {
      if (signal?.aborted) return reject(new DOMException("Aborted", "AbortError"));
      signal?.addEventListener(
        "abort",
        () => reject(new DOMException("Aborted", "AbortError")),
        { once: true },
      );
    });
  }

  const win = window as unknown as { __zibbyMockBalance?: number };
  if (typeof win.__zibbyMockBalance !== "number") win.__zibbyMockBalance = 250;
  const charged = 3;
  win.__zibbyMockBalance = Math.max(0, win.__zibbyMockBalance - charged);
  const terminal = { charged_cr: charged, balance_cr: win.__zibbyMockBalance };
  return {
    text,
    model: request.model,
    stopReason: "end_turn",
    images: [],
    terminal,
    chargeKnown: true,
    requestId: `mock-gate-${callId}`,
  };
}

const base = createMockStream({
  cannedAnswer: (req) => {
    const override = hooks().__zibbyCannedAnswer?.(req);
    if (override !== undefined) return override;
    const action = req.action ?? "";
    const user = userText(req);
    if (action === "council_critique" || user.includes("Score every other answer")) {
      const labels = [...user.matchAll(/^Label (\w+):/gm)].map((match) => match[1]);
      const targets = labels.length > 0 ? labels : ["B"];
      return JSON.stringify(targets.map((label) => ({ targetLabel: label, score: 8, issue: "fine" })));
    }
    if (action === "council_revise" || user.includes("Critiques:")) {
      const labels = [...user.matchAll(/^- (\w+) score \d+:/gm)].map((match) => match[1]);
      const decisions = (labels.length > 0 ? labels : ["B"]).map((label) => ({
        targetLabel: label,
        verdict: "accept",
        reason: "ok",
      }));
      const previous = user.split("Your previous answer:\n")[1]?.split("\nCritiques:")[0] ?? "Mock revised answer.";
      return ["DECISIONS", JSON.stringify(decisions), "ANSWER", previous].join("\n");
    }
    if (action === "council_referee") {
      return "Mock short summary.";
    }
    return "Mock reply from Zibby. Nothing left the browser.";
  },
  quoteFor: () => 2,
});

/**
 * Canned `/api/ai` answers for local preview and e2e. Optional
 * `window.__zibbyCouncilBreak = { broken, answers }` fails the third first-round
 * answer with HTTP 400 so resume/failure specs stay offline.
 * `window.__zibbySeatDelays`, `__zibbyCannedAnswer`, and `__zibbyStreamGate` tune
 * timing, bodies, and gated streaming.
 */
export const mockStreamZibbyAi = async (
  request: ZibbyRequest,
  options?: ZibbyStreamOptions,
): Promise<Awaited<ReturnType<typeof base>>> => {
  await applySeatDelay(request);
  const state = breakState();
  if (state && isFirstRoundAnswer(request)) {
    const target = state.onlyModel;
    if (target) {
      if (state.broken && modelId(request) === target) {
        throw new ZibbyAiError("unknown", state.message ?? `model not found; request used key sk-test-0000`, {
          status: 400,
          details: { error: "unknown" },
        });
      }
      state.answers += 1;
    } else {
      state.answers += 1;
      if (state.broken && state.answers >= 3) {
        throw new ZibbyAiError("unknown", state.message ?? `model not found; request used key sk-test-0000`, {
          status: 400,
          details: { error: "unknown" },
        });
      }
    }
  }
  if (streamGate() && isFirstRoundAnswer(request)) {
    return gatedAnswerStream(request, options ?? {});
  }
  return base(request, options);
};
