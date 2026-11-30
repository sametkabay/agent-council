// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sampleEvents } from "@/testing/sampleEvents";
import { InspectorPanel } from "./InspectorPanel";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const all = sampleEvents();
const upTo = (seq: number) => all.filter((event) => event.seq <= seq);

function show(seq: number, started = seq > 0) {
  return render(<InspectorPanel events={upTo(seq)} seatNames={["Ada", "Bo", "Cy"]} locale="en" started={started} onFilterLog={() => {}} />);
}

const pickCall = (name: RegExp) => fireEvent.click(screen.getAllByRole("option").find((option) => name.test(option.textContent ?? ""))!);
const tab = (name: string) => fireEvent.click(screen.getByRole("tab", { name }));

describe("InspectorPanel", () => {
  it("says the replay has not started before the first event", () => {
    show(0);
    expect(screen.getByText(/Replay has not started/)).toBeTruthy();
    expect(screen.queryAllByRole("option")).toHaveLength(0);
  });

  it("lists only the calls the position has reached, and follows the one being replayed", () => {
    const { rerender } = show(18);
    expect(screen.getAllByRole("option")).toHaveLength(4);
    expect(screen.getByRole("option", { selected: true }).textContent).toContain("Critique");
    rerender(<InspectorPanel events={upTo(30)} seatNames={["Ada", "Bo", "Cy"]} locale="en" started onFilterLog={() => {}} />);
    expect(screen.getAllByRole("option")).toHaveLength(6);
  });

  it("offers the six tabs of the call inspector and switches between them with the arrow keys", () => {
    show(50);
    const tabs = screen.getByRole("tablist", { name: "Call inspector" });
    expect(within(tabs).getAllByRole("tab").map((item) => item.textContent)).toEqual(["Prompt", "Stream", "JSON", "Decisions", "Scores", "Metrics"]);
    const first = within(tabs).getAllByRole("tab")[0]!;
    first.focus();
    fireEvent.keyDown(first, { key: "ArrowRight" });
    expect(document.activeElement?.textContent).toBe("Stream");
    fireEvent.keyDown(document.activeElement!, { key: "End" });
    expect(document.activeElement?.textContent).toBe("Metrics");
  });

  it("shows the validation errors and the repair diff of a call that needed a repair", () => {
    show(49);
    pickCall(/S2.*Revision/);
    tab("JSON");
    expect(screen.getByText(/Validation errors \(\d+\)/)).toBeTruthy();
    expect(screen.getByText("Repair diff")).toBeTruthy();
    expect(document.querySelectorAll("ins, del").length).toBeGreaterThan(0);
  });

  it("a clean call has no validation errors", () => {
    show(49);
    pickCall(/S1.*Revision/);
    tab("JSON");
    expect(screen.getByText("No validation errors")).toBeTruthy();
    expect(screen.queryByText("Repair diff")).toBeNull();
  });

  it("names no author in the score table before the round's scores are computed", () => {
    show(34);
    pickCall(/S1.*Critique/);
    tab("Scores");
    expect(screen.getByText("Authors are named once the round's scores are computed.")).toBeTruthy();
    cleanup();
    show(35);
    pickCall(/S1.*Critique/);
    tab("Scores");
    expect(screen.queryByText("Authors are named once the round's scores are computed.")).toBeNull();
    expect(screen.getByText("Judge × answer matrix")).toBeTruthy();
  });

  it("filters the log to the picked call", () => {
    const onFilterLog = vi.fn();
    render(<InspectorPanel events={upTo(30)} seatNames={[]} locale="en" started onFilterLog={onFilterLog} />);
    pickCall(/S2.*Answer/);
    fireEvent.click(screen.getByRole("button", { name: "Filter log to this call" }));
    expect(onFilterLog).toHaveBeenCalledWith("answer.1.1");
  });

  it("is read-only and never reaches for the network", () => {
    const spy = vi.fn();
    vi.stubGlobal("fetch", spy);
    show(77);
    expect(screen.getByText(/read-only/)).toBeTruthy();
    for (const name of ["Prompt", "Stream", "JSON", "Decisions", "Scores", "Metrics"]) tab(name);
    expect(spy).not.toHaveBeenCalled();
  });

  it("turns follow off when a call is picked, and back on from the button", () => {
    show(30);
    const follow = screen.getByRole("switch", { name: /Follow/ });
    expect(follow.getAttribute("aria-checked")).toBe("true");
    pickCall(/S1.*Answer/);
    expect(screen.getByRole("switch", { name: /Follow/ }).getAttribute("aria-checked")).toBe("false");
    fireEvent.click(screen.getByRole("switch", { name: /Follow/ }));
    expect(screen.getByRole("switch", { name: /Follow/ }).getAttribute("aria-checked")).toBe("true");
  });
});

describe("InspectorPanel call list", () => {
  it("scrolls the list, not the page, so the followed call is in view", () => {
    // jsdom has no layout: 48 px rows in a 96 px window.
    const index = (node: HTMLElement) => [...node.parentElement!.children].indexOf(node);
    vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(function (this: HTMLElement) {
      return this.matches("li") ? index(this) * 48 : 0;
    });
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
      return this.matches("li") ? 48 : 0;
    });
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function (this: HTMLElement) {
      return this.matches("ul") ? 96 : 0;
    });
    show(50);
    const list = screen.getByRole("listbox", { name: "Calls" });
    const rows = screen.getAllByRole("option");
    const at = rows.findIndex((row) => row.getAttribute("aria-selected") === "true");
    expect(at).toBeGreaterThan(1);
    // The followed row ends at the foot of the window.
    expect(list.scrollTop).toBe((at + 1) * 48 - 96);
    vi.restoreAllMocks();
  });
});

describe("InspectorPanel seat filter", () => {
  const panel = (seatFilter: { seat: number; nonce: number } | null, seq = 50) => (
    <InspectorPanel events={upTo(seq)} seatNames={["Ada", "Bo", "Cy"]} locale="en" started onFilterLog={() => {}} seatFilter={seatFilter} />
  );

  it("a seat asked for from the stage narrows the list to its calls and shows its latest", () => {
    const { rerender } = render(panel(null));
    const before = screen.getAllByRole("option").length;
    rerender(panel({ seat: 1, nonce: 1 }));
    const options = screen.getAllByRole("option");
    expect(options.length).toBeLessThan(before);
    for (const option of options) expect(option.textContent).toContain("S2");
    expect(screen.getByRole("option", { selected: true }).textContent).toContain("S2");
  });

  it("the same seat asked for again counts again, once the filter was changed by hand", () => {
    const { rerender } = render(panel({ seat: 0, nonce: 1 }));
    fireEvent.click(within(screen.getByRole("radiogroup", { name: "Seat" })).getByRole("radio", { name: /All/ }));
    rerender(panel({ seat: 0, nonce: 2 }));
    for (const option of screen.getAllByRole("option")) expect(option.textContent).toContain("S1");
  });

  it("scrolls to the open call once a hidden list is shown (phone tab, closed drawer)", () => {
    const index = (node: HTMLElement) => [...node.parentElement!.children].indexOf(node);
    let shown = false;
    const callbacks: Array<() => void> = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          callbacks.push(callback);
        }
        observe() {}
        disconnect() {}
      },
    );
    vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(function (this: HTMLElement) {
      return this.matches("li") && shown ? index(this) * 48 : 0;
    });
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
      return this.matches("li") && shown ? 48 : 0;
    });
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function (this: HTMLElement) {
      return this.matches("ul") && shown ? 96 : 0;
    });
    show(50);
    const list = screen.getByRole("listbox", { name: "Calls" });
    // Hidden: every measure is 0 and the list stays where it is.
    expect(list.scrollTop).toBe(0);
    shown = true;
    act(() => callbacks.forEach((callback) => callback()));
    const at = screen.getAllByRole("option").findIndex((row) => row.getAttribute("aria-selected") === "true");
    expect(at).toBeGreaterThan(1);
    expect(list.scrollTop).toBe((at + 1) * 48 - 96);
    vi.restoreAllMocks();
  });
});

describe("inspector: a call cut short", () => {
  it("shows its partial reply on the Stream tab, in one piece, with a label that says it was stopped", async () => {
    const { makeEvent } = await import("@/testing/sampleEvents");
    const base = { phase: "answer", round: 1, seat: 0, call: "answer.1.0", att: 1 } as const;
    const events = [
      makeEvent(1, "call.started", { ...base, data: { prompt: "p" } }),
      makeEvent(2, "call.failed", { ...base, lvl: "error", data: { message: "Cancelled", latencyMs: 60, partialText: "Close the street" } }),
    ];
    render(<InspectorPanel events={events} seatNames={["Ada", "Bo", "Cy"]} locale="en" started onFilterLog={() => {}} />);
    fireEvent.click(screen.getByRole("tab", { name: "Stream" }));
    expect(screen.queryByText(/No stream events for this call/)).toBeNull();
    expect(screen.getByText("Partial: stopped before it finished. What streamed by then, in one piece:")).toBeTruthy();
    expect(screen.getByText("Close the street")).toBeTruthy();
    cleanup();
    // A provider error cut the reply short: the same reply, labelled as a failure, not a stop.
    const failedEvents = [events[0]!, makeEvent(2, "call.failed", { ...base, lvl: "error", data: { message: "HTTP 503", latencyMs: 60, partialText: "Close the street" } })];
    render(<InspectorPanel events={failedEvents} seatNames={["Ada", "Bo", "Cy"]} locale="en" started onFilterLog={() => {}} />);
    fireEvent.click(screen.getByRole("tab", { name: "Stream" }));
    expect(screen.getByText("Partial: the call failed before it finished. What streamed by then, in one piece:")).toBeTruthy();
  });

  it("a call that ended while the session runs (not in the log yet) shows its time, never a dash (AGE-196)", () => {
    const stream = { call: "critique.1.0", seat: 0 as const, phase: "critique" as const, round: 1, att: 1, text: "", reasoning: "", done: true, ms: 12_900 };
    render(<InspectorPanel events={[]} seatNames={["Ada", "Bo", "Cy"]} locale="en" started onFilterLog={() => {}} streams={[stream]} />);
    const row = screen.getByRole("option");
    expect(row.textContent).toMatch(/12\.9 s/);
    expect(row.textContent).not.toMatch(/—/);
  });

  it("a finished call with no measured time at all still says '—', and why", () => {
    const stream = { call: "critique.1.0", seat: 0 as const, phase: "critique" as const, round: 1, att: 1, text: "", reasoning: "", done: true, ms: null };
    render(<InspectorPanel events={[]} seatNames={["Ada", "Bo", "Cy"]} locale="en" started onFilterLog={() => {}} streams={[stream]} />);
    expect(screen.getByRole("option").textContent).toMatch(/—/);
  });
});
