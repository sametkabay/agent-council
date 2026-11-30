import { describe, expect, it } from "vitest";
import { makeEvent } from "@/testing/sampleEvents";
import { buildCallView } from "./callView.ts";
import { eventSummary } from "./format.ts";
import { translate } from "@/i18n";

const base = { phase: "answer", round: 1, seat: 0, call: "answer.1.0" } as const;
const t = (key: Parameters<typeof translate>[1], vars?: Record<string, string | number>) => translate("en", key, vars);

describe("call view: reasoning", () => {
  it("joins the streamed thought apart from the reply, and does not count a thought-only piece as a reply chunk", () => {
    const view = buildCallView(
      [
        makeEvent(1, "call.started", { ...base, att: 1, data: { prompt: "p" } }),
        makeEvent(2, "call.delta", { ...base, att: 1, data: { reasoning: "think " } }),
        makeEvent(3, "call.delta", { ...base, att: 1, data: { text: "Hel", reasoning: "more" } }),
        makeEvent(4, "call.delta", { ...base, att: 1, data: { text: "lo" } }),
      ],
      "answer.1.0",
    )!;
    const attempt = view.attempts[0]!;
    expect(attempt.deltas).toEqual(["Hel", "lo"]);
    expect(attempt.streamed).toBe("Hello");
    expect(attempt.reasoning).toBe("think more");
    expect(view.metrics.deltaChunks).toBe(2);
  });

  it("takes the thought from the completed call, which is all a stored session has", () => {
    const view = buildCallView(
      [
        makeEvent(1, "call.started", { ...base, att: 1, data: { prompt: "p" } }),
        makeEvent(2, "call.completed", { ...base, att: 1, data: { chars: 4, latencyMs: 90, ttftMs: 30, reasoning: "kept" } }),
        makeEvent(3, "answer.submitted", { ...base, att: 1, data: { text: "done" } }),
      ],
      "answer.1.0",
    )!;
    expect(view.attempts[0]!.reasoning).toBe("kept");
    expect(view.attempts[0]!.deltas).toEqual([]);
    // An older recording has none, and opens as before.
    const old = buildCallView(
      [makeEvent(1, "call.started", { ...base, att: 1, data: { prompt: "p" } }), makeEvent(2, "call.completed", { ...base, att: 1, data: { chars: 4 } })],
      "answer.1.0",
    )!;
    expect(old.attempts[0]!.reasoning).toBeNull();
  });

  it("summarises a delta row by its reply, or by its thought when it only has that", () => {
    const row = (data: Record<string, unknown>) => eventSummary(makeEvent(1, "call.delta", { ...base, att: 1, data }), t, "en");
    expect(row({ text: "Hello\nworld" })).toBe("Hello world");
    expect(row({ reasoning: "Weighing it" })).toBe("Thinking: Weighing it");
  });
});

describe("call view: a call cut short", () => {
  it("keeps the partial reply and the thought of the failed attempt, when the log has no deltas", () => {
    const view = buildCallView(
      [
        makeEvent(1, "call.started", { ...base, att: 1, data: { prompt: "p" } }),
        makeEvent(2, "call.failed", { ...base, att: 1, lvl: "error", data: { message: "Cancelled", latencyMs: 80, partialText: "Close the", partialReasoning: "Weigh" } }),
      ],
      "answer.1.0",
    )!;
    const attempt = view.attempts[0]!;
    expect(attempt.outcome).toBe("failed");
    expect(attempt.partial).toBe("Close the");
    expect(attempt.deltas).toEqual([]);
    expect(attempt.reasoning).toBe("Weigh");
  });

  it("has no partial reply for a call that failed before it streamed", () => {
    const view = buildCallView(
      [makeEvent(1, "call.started", { ...base, att: 1, data: { prompt: "p" } }), makeEvent(2, "call.failed", { ...base, att: 1, lvl: "error", data: { message: "HTTP 503" } })],
      "answer.1.0",
    )!;
    expect(view.attempts[0]!.partial).toBeNull();
  });
});
