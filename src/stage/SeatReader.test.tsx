// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { translate, type Locale } from "@/i18n";
import { installDialogPolyfill } from "@/testing/domHelpers";
import type { ReaderData } from "./readerView";
import { SeatReader, type SeatReaderProps } from "./SeatReader";

beforeEach(installDialogPolyfill);
afterEach(cleanup);

const data = (over: Partial<ReaderData> = {}): ReaderData => ({
  seat: 1,
  text: "Close the street on weekends.",
  draft: null,
  revised: null,
  notes: [],
  thought: "",
  ms: 2400,
  score: 8,
  ...over,
});

function setup(over: Partial<SeatReaderProps> = {}, locale: Locale = "en") {
  const props: SeatReaderProps = {
    open: true,
    locale,
    t: (key, vars) => translate(locale, key, vars),
    seat: 1,
    count: 3,
    model: "gpt-4.1",
    status: "done",
    statusLabel: "Done",
    data: data(),
    flowing: false,
    thoughtFlowing: false,
    onClose: vi.fn(),
    onSeat: vi.fn(),
    onInspect: vi.fn(),
    ...over,
  };
  render(<SeatReader {...props} />);
  return props;
}

describe("the seat reader", () => {
  it("shows the seat, its full model, its state and the whole answer", () => {
    setup();
    const dialog = screen.getByRole("dialog", { hidden: true });
    expect(dialog.textContent).toContain("gpt-4.1");
    expect(dialog.textContent).toContain("Done");
    expect(screen.getByRole("region", { name: "Answer" }).textContent).toContain("Close the street on weekends.");
  });

  it("has only the Answer when the seat did not revise, got no notes and did not think", () => {
    setup();
    expect(screen.queryByRole("tablist")).toBeNull();
  });

  it("offers Draft → Revised, Notes and Thinking only when there is something behind them", () => {
    setup({
      data: data({
        draft: "First draft.",
        revised: "Second draft, better.",
        thought: "Let me weigh it.",
        notes: [
          { round: 1, fromSeat: 0, score: 6, text: "Too long.", verdict: "accept", reason: "Cut a paragraph." },
          { round: 1, fromSeat: 2, score: 7, text: "Needs a source.", verdict: "reject", reason: "It is an opinion." },
          { round: 2, fromSeat: 2, score: 8, text: "Good.", verdict: null, reason: null },
        ],
      }),
    });
    const tabs = within(screen.getByRole("tablist", { name: "Reader sections" })).getAllByRole("tab");
    expect(tabs.map((tab) => tab.textContent)).toEqual(["Answer", "Draft → Revised", "Notes received", "Thinking"]);

    fireEvent.click(tabs[1]!);
    expect(screen.getByText("Draft")).toBeTruthy();
    expect(screen.getByText("Revised")).toBeTruthy();

    fireEvent.click(tabs[2]!);
    const notes = screen.getAllByRole("listitem");
    expect(notes).toHaveLength(3);
    expect(notes[0]!.textContent).toContain("Accepted");
    expect(notes[0]!.textContent).toContain("Cut a paragraph.");
    expect(notes[1]!.textContent).toContain("Rejected");
    expect(notes[2]!.textContent).toContain("Not answered yet");

    fireEvent.click(tabs[3]!);
    expect(screen.getByRole("region", { name: "Thought, as the model streams it" }).textContent).toBe("Let me weigh it.");
  });

  it("← and → walk the seats in a ring, and Esc closes", () => {
    const props = setup({ seat: 0 });
    fireEvent.keyDown(document.body, { key: "ArrowRight" });
    expect(props.onSeat).toHaveBeenLastCalledWith(1);
    fireEvent.keyDown(document.body, { key: "ArrowLeft" });
    expect(props.onSeat).toHaveBeenLastCalledWith(2);
    fireEvent.click(screen.getByRole("button", { name: "Next seat" }));
    expect(props.onSeat).toHaveBeenLastCalledWith(1);
    fireEvent.click(screen.getByRole("button", { name: "Previous seat" }));
    expect(props.onSeat).toHaveBeenLastCalledWith(2);
    fireEvent.keyDown(document.body, { key: "ArrowRight", ctrlKey: true });
    expect(props.onSeat).toHaveBeenCalledTimes(4);
    fireEvent(screen.getByRole("dialog", { hidden: true }), new Event("cancel", { cancelable: true }));
    expect(props.onClose).toHaveBeenCalled();
  });

  it("only lands on the seats it was given, and leaves the arrows to the tab row", () => {
    const props = setup({
      seat: 0,
      seats: [0, 2],
      data: data({ thought: "x" }),
    });
    fireEvent.keyDown(document.body, { key: "ArrowRight" });
    expect(props.onSeat).toHaveBeenLastCalledWith(2);
    fireEvent.keyDown(screen.getAllByRole("tab")[0]!, { key: "ArrowRight" });
    expect(props.onSeat).toHaveBeenCalledTimes(1);
  });

  it("Inspect call hands the seat to the inspector; it is left out when nobody listens", () => {
    const props = setup();
    fireEvent.click(screen.getByRole("button", { name: "Inspect call" }));
    expect(props.onInspect).toHaveBeenCalledWith(1);
    cleanup();
    setup({ onInspect: undefined });
    expect(screen.queryByRole("button", { name: "Inspect call" })).toBeNull();
  });

  it("says what it waits for when the seat has no text yet, and speaks Turkish", () => {
    setup({ data: data({ text: "" }), status: "thinking", statusLabel: "Düşünüyor" }, "tr");
    expect(screen.getByText("Cevap hâlâ geliyor.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Çağrıyı incele" })).toBeTruthy();
  });
});
