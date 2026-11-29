import { describe, expect, it } from "vitest";
import { runCouncil } from "@/core/engine";
import { createMockModel } from "@/core/mockModel";
import type { LiveEvent } from "@/core/types";
import { makeEvent } from "@/testing/sampleEvents";
import { initialStage, reduceStage, streamedAnswer, type StageState } from "./stage.ts";

const delta = (seat: number, phase: "answer" | "revise" | "critique", data: Record<string, unknown>) =>
  makeEvent(1, "call.delta", { seat, phase, round: 1, call: `${phase}.1.${seat}`, att: 1, data });
const started = (seat: number) => makeEvent(1, "call.started", { seat, phase: "answer", round: 1, call: `answer.1.${seat}`, att: 1 });

function feed(events: LiveEvent[], state = initialStage(2)): StageState {
  return events.reduce(reduceStage, state);
}

describe("stage: streamed reply and thought", () => {
  it("grows the reply and the thought apart, per seat, and counts the typed characters", () => {
    const state = feed([
      started(0),
      delta(0, "answer", { reasoning: "Weigh " }),
      delta(0, "answer", { reasoning: "both." }),
      delta(0, "answer", { text: "Close " }),
      delta(0, "answer", { text: "it." }),
      delta(1, "answer", { text: "Other" }),
    ]);
    const [first, second] = state.seats;
    expect(streamedAnswer(first!.stream)).toBe("Close it.");
    expect(first!.thought).toBe("Weigh both.");
    expect(first!.typed).toBe("Close it.".length);
    expect(streamedAnswer(second!.stream)).toBe("Other");
    expect(second!.thought).toBe("");
  });

  it("starts an attempt from nothing, and the submitted text clears the live reply but keeps the thought", () => {
    let state = feed([started(0), delta(0, "answer", { text: "first try", reasoning: "hm" })]);
    state = feed([started(0)], state);
    expect(state.seats[0]!.stream.raw).toBe("");
    expect(state.seats[0]!.thought).toBe("");
    state = feed([delta(0, "answer", { text: "second", reasoning: "ok" }), makeEvent(2, "answer.submitted", { seat: 0, phase: "answer", round: 1, data: { text: "second" } })], state);
    expect(state.seats[0]!.stream.raw).toBe("");
    expect(state.seats[0]!.text).toBe("second");
    expect(state.seats[0]!.thought).toBe("ok");
  });

  it("takes the thought from a completed call, which is what a stored session has", () => {
    const state = feed([makeEvent(3, "call.completed", { seat: 1, phase: "answer", round: 1, call: "answer.1.1", att: 1, data: { chars: 3, reasoning: "kept thought" } })]);
    expect(state.seats[1]!.thought).toBe("kept thought");
    expect(feed([makeEvent(3, "call.completed", { seat: 1, data: { chars: 3 } })]).seats[1]!.thought).toBe("");
  });

  it("a phase start wipes what the last phase streamed", () => {
    let state = feed([started(0), delta(0, "answer", { text: "x", reasoning: "y" })]);
    state = feed([makeEvent(5, "phase.started", { phase: "revise", round: 2 })], state);
    expect(state.seats[0]!.stream.raw).toBe("");
    expect(state.seats[0]!.thought).toBe("");
    state = feed([delta(0, "critique", { text: "[]", reasoning: "z" }), makeEvent(6, "phase.started", { phase: "critique", round: 2 })], state);
    expect(state.seats[0]!.thought).toBe("");
  });

  it("ignores events of the referee and of nobody", () => {
    const before = initialStage(2);
    expect(reduceStage(before, makeEvent(1, "call.delta", { seat: "hakem", data: { text: "x" } }))).toBe(before);
    expect(reduceStage(before, makeEvent(1, "call.started", { seat: "hakem" }))).toBe(before);
    expect(reduceStage(before, makeEvent(1, "call.completed", { seat: "hakem", data: { reasoning: "r" } }))).toBe(before);
  });

  it("accepts a delta that counts characters instead of carrying text", () => {
    const state = feed([makeEvent(1, "call.delta", { seat: 0, data: { chars: 12 } })]);
    expect(state.seats[0]!.typed).toBe(12);
  });

  it("shows a critique's thought but never its scores", () => {
    const state = feed([delta(0, "critique", { text: '[{"targetLabel":"B"', reasoning: "scoring" })]);
    expect(streamedAnswer(state.seats[0]!.stream)).toBe("");
    expect(state.seats[0]!.thought).toBe("scoring");
  });

  it("shows a revision only from its ANSWER line on", () => {
    const raw = (text: string) => ({ phase: "revise" as const, raw: text });
    expect(streamedAnswer(raw('DECISIONS\n[{"targetLabel":"B"'))).toBe("");
    expect(streamedAnswer(raw('DECISIONS\n[]\nANSWER\nThe '))).toBe("The ");
    expect(streamedAnswer(raw("ANSWER:\n  Plain"))).toBe("Plain");
    // No markers and no JSON: a model that skipped the format shows as it comes.
    expect(streamedAnswer(raw("Just prose"))).toBe("Just prose");
    expect(streamedAnswer(raw("[1] maybe json"))).toBe("");
    expect(streamedAnswer({ phase: null, raw: "x" })).toBe("");
  });

  it("follows a whole streamed council run: every seat has its thought once it is done", async () => {
    const result = await runCouncil(
      { question: "Pick one.", agentCount: 2, rounds: 2, seed: 2, hakemProfileId: null },
      createMockModel(2, { chunkChars: 8, reasoning: "mulling" }),
      { deltaIntervalMs: 0 },
    );
    const state = result.events.reduce(reduceStage, initialStage(2));
    for (const seat of state.seats) {
      expect(seat.thought).toBe("mulling");
      expect(seat.stream.raw).toBe("");
      expect(seat.text).not.toBeNull();
    }
  });
});

describe("stage: a call cut short keeps its reply", () => {
  const failed = (data: Record<string, unknown>, seq = 4) =>
    makeEvent(seq, "call.failed", { seat: 0, phase: "answer", round: 1, call: "answer.1.0", att: 1, lvl: "error", data: { message: "Cancelled", latencyMs: 30, ...data } });

  it("keeps the streamed reply and the thought on the failed seat, not live any more", () => {
    const state = feed([started(0), delta(0, "answer", { text: "Close the ", reasoning: "Weigh " }), delta(0, "answer", { text: "street", reasoning: "it." }), failed({ partialText: "Close the street", partialReasoning: "Weigh it." })]);
    const seat = state.seats[0]!;
    expect(seat.failed).toBe(true);
    expect(seat.status).toBe("failed");
    expect(streamedAnswer(seat.stream)).toBe("Close the street");
    expect(seat.thought).toBe("Weigh it.");
  });

  it("feeds a stored session the same way: the failed call alone carries the reply", () => {
    const state = feed([started(0), failed({ partialText: "Close the street" })]);
    expect(state.seats[0]!.status).toBe("failed");
    expect(streamedAnswer(state.seats[0]!.stream)).toBe("Close the street");
  });

  it("an older failed call with no partial reply leaves nothing to show", () => {
    const state = feed([started(0), failed({})]);
    expect(state.seats[0]!.failed).toBe(true);
    expect(streamedAnswer(state.seats[0]!.stream)).toBe("");
    expect(state.seats[0]!.thought).toBe("");
  });

  it("a retry starts from nothing, and the partial reply of the failed attempt goes with it", () => {
    let state = feed([started(0), failed({ partialText: "half an" }), makeEvent(5, "call.retry", { seat: 0, phase: "answer", round: 1, call: "answer.1.0", att: 1, data: { next: 2 } })]);
    expect(streamedAnswer(state.seats[0]!.stream)).toBe("half an");
    state = feed([makeEvent(6, "call.started", { seat: 0, phase: "answer", round: 1, call: "answer.1.0", att: 2 })], state);
    expect(state.seats[0]!.stream.raw).toBe("");
    expect(state.seats[0]!.failed).toBe(false);
  });
});
