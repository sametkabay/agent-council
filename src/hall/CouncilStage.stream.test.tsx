// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { makeEvent } from "@/testing/sampleEvents";
import { CouncilStage } from "./CouncilStage.tsx";
import { initialStage, reduceStage, type StageState } from "./stage.ts";

afterEach(cleanup);

const started = makeEvent(1, "call.started", { seat: 0, phase: "answer", round: 1, call: "answer.1.0", att: 1 });
const delta = (data: Record<string, unknown>) => makeEvent(2, "call.delta", { seat: 0, phase: "answer", round: 1, call: "answer.1.0", att: 1, data });

function writing(...events: ReturnType<typeof delta>[]): StageState {
  let state = reduceStage(initialStage(3), makeEvent(0, "phase.started", { phase: "answer", round: 1 }));
  state = reduceStage(state, started);
  return events.reduce(reduceStage, state);
}

function show(state: StageState, locale: "en" | "tr" = "en") {
  return render(<CouncilStage state={state} speed="1x" reduced={false} locale={locale} layout="wide" seatNames={["Ada", "Bo", "Cy"]} refereeName={null} />);
}

const card = (seat: number) => document.querySelector(`.cs-seat[data-seat="${seat}"] .cs-card`)!;

describe("stage card while a reply streams", () => {
  it("shows the reply as it arrives, in the card's live text, and the placeholder before that", () => {
    const { rerender } = show(writing());
    expect(card(0).querySelector(".cs-card-lines")).not.toBeNull();
    expect(card(0).querySelector(".cs-card-text")).toBeNull();
    rerender(<CouncilStage state={writing(delta({ text: "Close the street " }))} speed="1x" reduced={false} locale="en" layout="wide" seatNames={["Ada", "Bo", "Cy"]} refereeName={null} />);
    const text = card(0).querySelector(".cs-card-text")!;
    expect(text.textContent).toBe("Close the street");
    expect(text.getAttribute("data-live")).toBe("true");
    rerender(<CouncilStage state={writing(delta({ text: "Close the street " }), delta({ text: "on weekends." }))} speed="1x" reduced={false} locale="en" layout="wide" seatNames={["Ada", "Bo", "Cy"]} refereeName={null} />);
    expect(card(0).querySelector(".cs-card-text")!.textContent).toBe("Close the street on weekends.");
    // Another seat is untouched.
    expect(card(1).querySelector(".cs-card-text")).toBeNull();
  });

  it("offers the thought only once there is one, folded, and opens it in place of the reply", () => {
    show(writing(delta({ text: "Answer so far" })));
    expect(card(0).querySelector(".cs-card-think")).toBeNull();
    cleanup();
    show(writing(delta({ reasoning: "Weighing both sides" }), delta({ text: "Answer so far" })));
    const toggle = screen.getByRole("button", { name: /Thinking/ });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(toggle.getAttribute("data-live")).toBe("true");
    expect(card(0).querySelector(".cs-card-thought")).toBeNull();
    expect(card(0).textContent).not.toContain("Weighing");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(card(0).querySelector(".cs-card-thought")!.textContent).toBe("Weighing both sides");
    expect(card(0).textContent).not.toContain("Answer so far");
    fireEvent.click(toggle);
    expect(card(0).querySelector(".cs-card-text")!.textContent).toBe("Answer so far");
  });

  it("keeps the thought button on a finished card, labelled as a past thought, and in Turkish", () => {
    let state = writing(delta({ reasoning: "Düşünce metni", text: "Yanıt" }));
    state = reduceStage(state, makeEvent(3, "answer.submitted", { seat: 0, phase: "answer", round: 1, data: { text: "Yanıt" } }));
    show(state, "tr");
    const toggle = screen.getByRole("button", { name: /Düşünce/ });
    expect(toggle.getAttribute("data-live")).toBeNull();
    expect(card(0).querySelector(".cs-card-text")!.textContent).toBe("Yanıt");
    expect(card(0).querySelector(".cs-card-text")!.getAttribute("data-live")).toBeNull();
  });

  it("labels the button 'Düşünüyor' while it thinks", () => {
    show(writing(delta({ reasoning: "x" })), "tr");
    expect(screen.getByRole("button", { name: /Düşünüyor/ })).toBeTruthy();
    // The plain "writing" label gives way to it.
    expect(card(0).querySelector(".cs-card-live")).toBeNull();
  });

  it("does not put the reply of a critique on the card", () => {
    let state = writing();
    state = reduceStage(state, makeEvent(5, "phase.started", { phase: "critique", round: 1 }));
    state = reduceStage(state, makeEvent(6, "call.delta", { seat: 0, phase: "critique", round: 1, call: "critique.1.0", att: 1, data: { text: '[{"targetLabel"' } }));
    show(state);
    expect(card(0).textContent).not.toContain("targetLabel");
  });
});
