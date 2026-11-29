// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeEvent } from "@/testing/sampleEvents";
import { CouncilStage, type CouncilStageProps } from "./CouncilStage.tsx";
import { initialStage, reduceStage, type StageState } from "./stage.ts";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const started = makeEvent(1, "call.started", { seat: 0, phase: "answer", round: 1, call: "answer.1.0", att: 1 });
const delta = (data: Record<string, unknown>) => makeEvent(2, "call.delta", { seat: 0, phase: "answer", round: 1, call: "answer.1.0", att: 1, data });

function writing(...events: ReturnType<typeof delta>[]): StageState {
  let state = reduceStage(initialStage(3), makeEvent(0, "phase.started", { phase: "answer", round: 1 }));
  state = reduceStage(state, started);
  return events.reduce(reduceStage, state);
}

function stage(state: StageState, locale: "en" | "tr" = "en", extra: Partial<CouncilStageProps> = {}) {
  return <CouncilStage state={state} speed="1x" reduced={false} locale={locale} mode="ring" seatNames={["Ada", "Bo", "Cy"]} refereeName={null} live {...extra} />;
}

const show = (state: StageState, locale: "en" | "tr" = "en", extra: Partial<CouncilStageProps> = {}) => render(stage(state, locale, extra));
const card = (seat: number) => document.querySelector(`.cs-seat[data-seat="${seat}"] .idea-card`)!;
const chip = (seat: number) => document.querySelector(`.cs-seat[data-seat="${seat}"] .status-chip`)!.textContent;

describe("stage card while a reply streams", () => {
  it("shows the reply as it arrives, in the card's live text, and the placeholder before that", () => {
    const { rerender } = show(writing());
    expect(card(0).querySelector(".live-lines")).not.toBeNull();
    expect(card(0).querySelector(".live-text")).toBeNull();
    expect(chip(0)).toBe("Thinking");
    rerender(stage(writing(delta({ text: "Close the street " }))));
    const text = card(0).querySelector(".live-text")!;
    expect(text.textContent).toBe("Close the street");
    expect(text.getAttribute("data-live")).toBe("true");
    expect(chip(0)).toBe("Writing");
    rerender(stage(writing(delta({ text: "Close the street " }), delta({ text: "on weekends." }))));
    expect(card(0).querySelector(".live-text")!.textContent).toBe("Close the street on weekends.");
    // Another seat is untouched.
    expect(card(1).querySelector(".live-text")).toBeNull();
    expect(chip(1)).toBe("Thinking");
  });

  it("the body follows the last line while the text streams, and is a scrollable box on every live card", () => {
    show(writing(delta({ text: "Close the street" })));
    expect(card(0).querySelector(".idea-card__body")!.getAttribute("data-follow")).toBe("true");
    expect(card(0).querySelector(".idea-card__body")!.getAttribute("data-scrollable")).toBe("true");
    expect(card(1).querySelector(".idea-card__body")!.getAttribute("data-follow")).toBeNull();
  });

  it("offers the thought only once there is one, folded, and opens it in place of the reply", () => {
    show(writing(delta({ text: "Answer so far" })));
    expect(card(0).querySelector(".live-think")).toBeNull();
    cleanup();
    show(writing(delta({ reasoning: "Weighing both sides" }), delta({ text: "Answer so far" })));
    const toggle = screen.getByRole("button", { name: /Thinking/ });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(toggle.getAttribute("data-live")).toBe("true");
    expect(card(0).querySelector(".live-text--thought")).toBeNull();
    expect(card(0).textContent).not.toContain("Weighing");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(card(0).querySelector(".live-text--thought")!.textContent).toBe("Weighing both sides");
    expect(card(0).textContent).not.toContain("Answer so far");
    fireEvent.click(toggle);
    expect(card(0).querySelector(".live-text")!.textContent).toBe("Answer so far");
  });

  it("the thought button and the score sit on different rows of the card, so they never meet", () => {
    let state = writing(delta({ reasoning: "x", text: "Answer" }));
    state = reduceStage(state, makeEvent(3, "answer.submitted", { seat: 0, phase: "answer", round: 1, data: { text: "Answer" } }));
    state = { ...state, seats: state.seats.map((seat) => (seat.seat === 0 ? { ...seat, score: 8.5 } : seat)) };
    show(state);
    const think = card(0).querySelector(".live-think")!;
    const score = card(0).querySelector(".score-badge")!;
    expect(think.closest(".idea-card__kind-row")).not.toBeNull();
    expect(score.closest(".idea-card__foot")).not.toBeNull();
    expect(score.textContent).toBe("8.5score");
  });

  it("keeps the thought button on a finished card, labelled as a past thought, and in Turkish", () => {
    let state = writing(delta({ reasoning: "Düşünce metni", text: "Yanıt" }));
    state = reduceStage(state, makeEvent(3, "answer.submitted", { seat: 0, phase: "answer", round: 1, data: { text: "Yanıt" } }));
    show(state, "tr");
    const toggle = screen.getByRole("button", { name: /Düşünce/ });
    expect(toggle.getAttribute("data-live")).toBeNull();
    expect(card(0).querySelector(".live-text")!.textContent).toBe("Yanıt");
    expect(card(0).querySelector(".live-text")!.getAttribute("data-live")).toBeNull();
    expect(card(0).querySelector(".idea-card__body")!.getAttribute("data-follow")).toBeNull();
  });

  it("labels the button 'Düşünüyor' while it thinks", () => {
    show(writing(delta({ reasoning: "x" })), "tr");
    expect(screen.getByRole("button", { name: /Düşünüyor/ })).toBeTruthy();
    expect(chip(0)).toBe("Düşünüyor");
  });

  it("does not put the reply of a critique on the card", () => {
    let state = writing();
    state = reduceStage(state, makeEvent(5, "phase.started", { phase: "critique", round: 1 }));
    state = reduceStage(state, makeEvent(6, "call.delta", { seat: 0, phase: "critique", round: 1, call: "critique.1.0", att: 1, data: { text: '[{"targetLabel"' } }));
    show(state);
    expect(card(0).textContent).not.toContain("targetLabel");
  });

  it("a finished call says how long it took, from the measured latency", () => {
    let state = writing(delta({ text: "Yes." }));
    state = reduceStage(state, makeEvent(3, "call.completed", { seat: 0, phase: "answer", round: 1, call: "answer.1.0", att: 1, data: { latencyMs: 7040 } }));
    state = reduceStage(state, makeEvent(4, "answer.submitted", { seat: 0, phase: "answer", round: 1, data: { text: "Yes." } }));
    show(state);
    expect(chip(0)).toBe("Done · 7.0 s");
    expect(chip(1)).toBe("Thinking");
  });
});

describe("a long wait for a first token", () => {
  it("turns 'Thinking' into 'Still thinking · 45 s' after 20 s, and a first token ends it", () => {
    vi.useFakeTimers();
    const { rerender } = show(writing());
    expect(chip(0)).toBe("Thinking");
    act(() => {
      vi.advanceTimersByTime(19_000);
    });
    expect(chip(0)).toBe("Thinking");
    act(() => {
      vi.advanceTimersByTime(26_000);
    });
    expect(chip(0)).toBe("Still thinking · 45 s");
    expect(card(0).querySelector(".seat-unit__avatar")!.getAttribute("data-ring")).toBe("true");
    rerender(stage(writing(delta({ text: "At last" }))));
    expect(chip(0)).toBe("Writing");
  });

  it("is not shown in a replay, which waits for nothing", () => {
    vi.useFakeTimers();
    show(writing(), "en", { live: false });
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(chip(0)).toBe("Thinking");
  });
});

describe("stage card of a call cut short", () => {
  it("keeps the streamed reply under Stopped, and it is not drawn as live", () => {
    const failed = makeEvent(3, "call.failed", {
      seat: 0,
      phase: "answer",
      round: 1,
      call: "answer.1.0",
      att: 1,
      lvl: "error",
      data: { message: "Cancelled", latencyMs: 40, partialText: "Close the street" },
    });
    // The session ends on the stop: its failure names the cut call, which is how the hall knows it was stopped.
    const ended = makeEvent(5, "session.failed", { round: null, phase: null, seat: null, data: { code: "call_failed", message: "answer.1.0 failed: Cancelled" } });
    const state = [failed, ended].reduce(reduceStage, writing(delta({ text: "Close the street" })));
    show(state);
    const text = card(0).querySelector(".live-text")!;
    expect(text.textContent).toBe("Close the street");
    expect(text.getAttribute("data-live")).toBeNull();
    expect(card(0).querySelector(".live-lines")).toBeNull();
    expect(chip(0)).toBe("Stopped");
  });

  it("shows the placeholder for a failed seat that streamed nothing", () => {
    show(reduceStage(writing(), makeEvent(3, "call.failed", { seat: 0, phase: "answer", round: 1, call: "answer.1.0", att: 1, data: { message: "HTTP 503" } })));
    expect(card(0).querySelector(".live-text")).toBeNull();
    expect(card(0).textContent).toContain("No answer came from this seat.");
  });
});
