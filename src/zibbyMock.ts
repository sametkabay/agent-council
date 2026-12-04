import { ZibbyAiError, type ZibbyRequest } from "@zibby-run/app-kit";
import { createMockStream } from "@zibby-run/app-kit/mock";

function userText(request: ZibbyRequest): string {
  const messages = request.payload?.messages;
  if (!Array.isArray(messages)) return "";
  const user = messages.find((m) => m && typeof m === "object" && (m as { role?: string }).role === "user");
  return typeof (user as { content?: unknown } | undefined)?.content === "string"
    ? ((user as { content: string }).content)
    : "";
}

type BreakState = { broken: boolean; answers: number };
type DelayMap = Record<string, number>;

type MockHooks = {
  __zibbyCouncilBreak?: BreakState;
  /** Per catalog model id → ms to wait before the canned stream (seat-timing / long-thinking). */
  __zibbySeatDelays?: DelayMap;
  /** Optional override for the canned answer body; return undefined to use the default. */
  __zibbyCannedAnswer?: (request: ZibbyRequest) => string | undefined;
};

function hooks(): MockHooks {
  return window as unknown as MockHooks;
}

function breakState(): BreakState | undefined {
  return hooks().__zibbyCouncilBreak;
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
 * `window.__zibbySeatDelays` and `window.__zibbyCannedAnswer` tune timing and bodies.
 */
export const mockStreamZibbyAi = async (
  request: ZibbyRequest,
  options?: Parameters<typeof base>[1],
): Promise<Awaited<ReturnType<typeof base>>> => {
  await applySeatDelay(request);
  const user = userText(request);
  const state = breakState();
  if (state && (request.action === "council_answer" || user.includes("Write your own answer"))) {
    state.answers += 1;
    if (state.broken && state.answers >= 3) {
      throw new ZibbyAiError("unknown", `model not found; request used key sk-test-0000`, {
        status: 400,
        details: { error: "unknown" },
      });
    }
  }
  return base(request, options);
};
