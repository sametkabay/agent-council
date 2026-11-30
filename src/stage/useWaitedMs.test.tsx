// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { initialStage, reduceStage, type StageState } from "@/hall/stage";
import { makeEvent } from "@/testing/sampleEvents";
import { THINK_LONG_MS } from "@/ui/motion";
import { seatStatusKey } from "./liveView";
import { useWaitedMs } from "./useWaitedMs";

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

let id = 0;
const phase = (name: "answer" | "critique" | "revise", round: number) => makeEvent(++id, "phase.started", { phase: name, round });
const call = (seat: number, name: "answer" | "revise", round: number) => makeEvent(++id, "call.started", { seat, phase: name, round, call: `${name}.${round}.${seat}`, att: 1 });
const submitted = (seat: number, type: "answer.submitted" | "revision.submitted", name: "answer" | "revise", round: number) =>
  makeEvent(++id, type, { seat, phase: name, round, data: { text: "Close the street." } });

function apply(state: StageState, ...events: ReturnType<typeof makeEvent>[]): StageState {
  return events.reduce(reduceStage, state);
}

/** Seat 0 answers in round 1 without a single token (a model that thinks and replies at once), then revises in round 2 the same way. */
describe("'still thinking' per round (AGE-208)", () => {
  it("counts a revision call from its own start, and turns 'still thinking' again after THINK_LONG_MS", () => {
    let state = apply(initialStage(2), phase("answer", 1), call(0, "answer", 1), call(1, "answer", 1));
    const { result, rerender } = renderHook(({ stage }) => useWaitedMs(stage, true), { initialProps: { stage: state } });
    act(() => vi.advanceTimersByTime(THINK_LONG_MS + 1000));
    expect(seatStatusKey(state.seats[0]!, result.current[0]!)).toBe("thinkingLong");

    // Round 1 ends for seat 0; critique; round 2 revises.
    state = apply(state, submitted(0, "answer.submitted", "answer", 1), submitted(1, "answer.submitted", "answer", 1), phase("critique", 1));
    rerender({ stage: state });
    state = apply(state, phase("revise", 2), call(0, "revise", 2));
    rerender({ stage: state });
    expect(state.seats[0]!.status).toBe("writing");
    expect(result.current[0]).toBe(0);
    expect(seatStatusKey(state.seats[0]!, result.current[0]!)).toBe("thinking");

    act(() => vi.advanceTimersByTime(THINK_LONG_MS - 2000));
    expect(seatStatusKey(state.seats[0]!, result.current[0]!)).toBe("thinking");
    act(() => vi.advanceTimersByTime(3000));
    expect(result.current[0]).toBeGreaterThanOrEqual(THINK_LONG_MS);
    expect(seatStatusKey(state.seats[0]!, result.current[0]!)).toBe("thinkingLong");
  });

  it("starts the revision count over even when no frame showed the seat leaving 'writing' in between", () => {
    let state = apply(initialStage(2), phase("answer", 1), call(0, "answer", 1));
    const { result, rerender } = renderHook(({ stage }) => useWaitedMs(stage, true), { initialProps: { stage: state } });
    act(() => vi.advanceTimersByTime(THINK_LONG_MS + 5000));
    expect(result.current[0]).toBeGreaterThanOrEqual(THINK_LONG_MS);
    // One batched update carries the seat from round 1's answer to round 2's revision.
    state = apply(state, submitted(0, "answer.submitted", "answer", 1), phase("critique", 1), phase("revise", 2), call(0, "revise", 2));
    rerender({ stage: state });
    expect(state.seats[0]!.status).toBe("writing");
    expect(result.current[0]).toBeLessThan(1000);
  });

  it("the first round's text left on the card is not a first token: a quiet revision still turns 'still thinking'", () => {
    let state = apply(initialStage(2), phase("answer", 1), call(0, "answer", 1));
    state = apply(state, makeEvent(++id, "call.delta", { seat: 0, phase: "answer", round: 1, call: "answer.1.0", att: 1, data: { text: "First answer." } }), makeEvent(++id, "answer.submitted", { seat: 0, phase: "answer", round: 1, data: { text: "First answer." } }), phase("critique", 1), phase("revise", 2), call(0, "revise", 2));
    expect(state.seats[0]!.text).toBe("First answer.");
    const { result } = renderHook(() => useWaitedMs(state, true));
    act(() => vi.advanceTimersByTime(THINK_LONG_MS * 2));
    expect(seatStatusKey(state.seats[0]!, result.current[0]!)).toBe("thinkingLong");
  });

  it("a revision that streams answer text or reasoning is not 'still thinking'", () => {
    const quiet = apply(initialStage(2), phase("answer", 1), call(0, "answer", 1), submitted(0, "answer.submitted", "answer", 1), phase("critique", 1), phase("revise", 2), call(0, "revise", 2));
    const delta = (data: Record<string, unknown>) => makeEvent(++id, "call.delta", { seat: 0, phase: "revise", round: 2, call: "revise.2.0", att: 1, data });
    for (const data of [{ text: "DECISIONS" }, { reasoning: "Weighing the notes" }]) {
      const state = apply(quiet, delta(data));
      const { result } = renderHook(() => useWaitedMs(state, true));
      act(() => vi.advanceTimersByTime(THINK_LONG_MS * 2));
      expect(seatStatusKey(state.seats[0]!, result.current[0]!)).not.toBe("thinkingLong");
      cleanup();
    }
  });
});
