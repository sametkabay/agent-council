// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CouncilEvent } from "@/core/types";
import { installDialogPolyfill } from "@/testing/domHelpers";
import { makeEvent } from "@/testing/sampleEvents";
import { CouncilStage, type CouncilStageProps } from "./CouncilStage.tsx";
import { initialStage, reduceStage, type StageState } from "./stage.ts";

beforeEach(installDialogPolyfill);
afterEach(cleanup);

const base = { phase: "answer", round: 1, att: 1 } as const;

/** Seat 0 is writing (some text has streamed), seat 1 has finished its answer, seat 2 has not started. */
function events(): CouncilEvent[] {
  return [
    makeEvent(1, "phase.started", { phase: "answer", round: 1 }),
    makeEvent(2, "call.started", { ...base, seat: 0, call: "answer.1.0", data: { prompt: "p" } }),
    makeEvent(3, "call.delta", { ...base, seat: 0, call: "answer.1.0", data: { text: "Close the street on weekends, " } }),
    makeEvent(4, "call.started", { ...base, seat: 1, call: "answer.1.1", data: { prompt: "p" } }),
    makeEvent(5, "call.completed", { ...base, seat: 1, call: "answer.1.1", data: { chars: 20, latencyMs: 3100, reasoning: "A short thought." } }),
    makeEvent(6, "answer.submitted", { ...base, seat: 1, call: "answer.1.1", data: { text: "Keep it open." } }),
  ];
}

function stateOf(list: CouncilEvent[]): StageState {
  return list.reduce(reduceStage, initialStage(3));
}

function stage(list: CouncilEvent[], extra: Partial<CouncilStageProps> = {}) {
  return (
    <CouncilStage state={stateOf(list)} events={list} speed="1x" reduced={false} locale="en" mode="ring" seatNames={["Ada", "Bo", "Cy"]} refereeName={null} live onSeat={() => undefined} {...extra} />
  );
}

const readButton = (seat: number) => document.querySelector<HTMLButtonElement>(`.cs-seat[data-seat="${seat}"] .idea-card__read`)!;

describe("the reader on the stage", () => {
  it("opens from a card that has text, while the seat is still writing, and keeps growing", () => {
    const list = events();
    const { rerender } = render(stage(list));
    expect(readButton(2)).toBeNull();
    fireEvent.click(readButton(0));
    const reader = screen.getByTestId("seat-reader");
    expect(reader.getAttribute("data-seat")).toBe("0");
    expect(within(reader).getByRole("region", { name: "Answer" }).textContent).toContain("Close the street on weekends,");
    expect(reader.textContent).toContain("Writing");
    const more = [...list, makeEvent(7, "call.delta", { ...base, seat: 0, call: "answer.1.0", data: { text: "and open it on weekdays." } })];
    rerender(stage(more));
    expect(within(screen.getByTestId("seat-reader")).getByRole("region", { name: "Answer" }).textContent).toContain("and open it on weekdays.");
  });

  it("opens on a seat that has finished, with its thought on its own tab, and moves to the next seat with →", () => {
    render(stage(events()));
    fireEvent.click(readButton(1));
    let reader = screen.getByTestId("seat-reader");
    expect(within(reader).getByRole("region", { name: "Answer" }).textContent).toBe("Keep it open.");
    expect(within(reader).getByRole("tab", { name: "Thinking" })).toBeTruthy();
    fireEvent.keyDown(document.body, { key: "ArrowLeft" });
    reader = screen.getByTestId("seat-reader");
    expect(reader.getAttribute("data-seat")).toBe("0");
  });

  it("Esc closes it and the focus goes back to the card that opened it", () => {
    render(stage(events()));
    const open = readButton(0);
    open.focus();
    fireEvent.click(open);
    expect(screen.getByTestId("seat-reader")).toBeTruthy();
    act(() => {
      fireEvent(screen.getByRole("dialog", { hidden: true }), new Event("cancel", { cancelable: true }));
    });
    expect(document.querySelector("dialog[open]")).toBeNull();
    expect(document.activeElement).toBe(readButton(0));
  });

  it("Inspect call closes the reader and hands the seat to the inspector", () => {
    const onSeat = vi.fn();
    render(stage(events(), { onSeat }));
    fireEvent.click(readButton(1));
    fireEvent.click(screen.getByRole("button", { name: "Inspect call" }));
    expect(onSeat).toHaveBeenCalledWith(1);
    expect(document.querySelector("dialog[open]")).toBeNull();
  });
});
