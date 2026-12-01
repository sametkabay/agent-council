// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { LiveStream } from "@/replay/controller";
import { sampleEvents } from "@/testing/sampleEvents";
import { InspectorPanel } from "./InspectorPanel";

afterEach(cleanup);

const stream = (over: Partial<LiveStream> = {}): LiveStream => ({
  call: "answer.1.1",
  seat: 1,
  phase: "answer",
  round: 1,
  att: 1,
  text: "",
  reasoning: "",
  done: false,
  ...over,
});

const names = ["Ada", "Bo", "Cy"];
const panel = (streams: LiveStream[], events = sampleEvents().filter((event) => event.seq <= 8), locale: "en" | "tr" = "en") => (
  <InspectorPanel events={events} seatNames={names} locale={locale} started onFilterLog={() => {}} streams={streams} />
);

describe("inspector: a call that is running", () => {
  it("lists it with the logged calls and follows it, waiting for the first token", () => {
    render(panel([stream()]));
    expect(screen.getAllByRole("option").some((option) => /Thinking/i.test(option.textContent ?? ""))).toBe(true);
    const live = screen.getByRole("region", { name: "Live call" });
    expect(live.textContent).toContain("Bo");
    expect(live.textContent).toContain("Waiting for the first token");
    expect(live.getAttribute("data-live")).toBe("running");
  });

  it("shows the reply and the thought apart, the thought foldable, both growing", () => {
    const { rerender } = render(panel([stream({ text: "Close the street", reasoning: "Think first" })]));
    const live = screen.getByRole("region", { name: "Live call" });
    expect(screen.getByRole("region", { name: "Reply so far" }).textContent).toBe("Close the street");
    const thought = screen.getByRole("region", { name: "Thinking" });
    expect(thought.textContent).toBe("Think first");
    expect(live.querySelector("details.ins-thought")!.hasAttribute("open")).toBe(true);
    fireEvent.click(live.querySelector("summary")!);
    rerender(panel([stream({ text: "Close the street on weekends", reasoning: "Think first, then write" })]));
    expect(screen.getByRole("region", { name: "Reply so far" }).textContent).toBe("Close the street on weekends");
    expect(screen.getByRole("region", { name: "Thinking" }).textContent).toBe("Think first, then write");
  });

  it("has no thought section for a model that does not think, and says so in Turkish", () => {
    render(panel([stream({ text: "Yanıt", done: true })], undefined, "tr"));
    expect(document.querySelector("details.ins-thought")).toBeNull();
    expect(screen.getByText(/Bu çağrı bitti/)).toBeTruthy();
  });

  it("a call that failed before the log has it says 'Error', never 'Done', and has no time (ui-ux-v4 §4.1)", () => {
    render(panel([stream({ call: "critique.1.1", phase: "critique", done: true, ended: "failed", ms: 14 })]));
    const row = screen.getAllByRole("option").find((option) => /Critique/.test(option.textContent ?? ""))!;
    expect(row.textContent).toMatch(/Error/);
    expect(row.textContent).not.toMatch(/Done|14 ms/);
    const live = screen.getByRole("region", { name: "Live call" });
    expect(live.textContent).toContain("This call failed");
    expect(live.textContent).toContain("No reply came.");
    expect(live.textContent).not.toContain("Waiting for the first token");
  });

  it("a call the user stopped is 'Stopped', in Turkish too", () => {
    render(panel([stream({ call: "critique.1.1", phase: "critique", done: true, ended: "cancelled" })], undefined, "tr"));
    expect(screen.getByRole("region", { name: "Canlı çağrı" }).textContent).toContain("Bu çağrı durduruldu");
  });

  it("lets the user pick another call, and a call the log already has is shown from the log", () => {
    const events = sampleEvents().filter((event) => event.seq <= 18);
    const first = events.find((event) => event.call !== null)!.call!;
    render(panel([stream({ call: first })], events));
    expect(screen.getByRole("region", { name: "Live call" })).toBeTruthy();
    fireEvent.click(screen.getAllByRole("option").at(-1)!);
    expect(screen.queryByRole("region", { name: "Live call" })).toBeNull();
    expect(screen.getByRole("tablist", { name: "Call inspector" })).toBeTruthy();
  });

  it("follows the latest call that is still running, else the latest one", () => {
    render(panel([stream({ call: "answer.1.0", seat: 0, text: "done one", done: true }), stream({ call: "answer.1.1", text: "running one" })]));
    expect(screen.getByRole("region", { name: "Reply so far" }).textContent).toBe("running one");
    cleanup();
    render(panel([stream({ call: "answer.1.0", seat: 0, text: "first", done: true }), stream({ call: "answer.1.1", text: "second", done: true })]));
    expect(screen.getByRole("region", { name: "Reply so far" }).textContent).toBe("second");
  });
});

describe("inspector: the thought of a finished call", () => {
  it("shows it on the Stream tab, folded, apart from the final text", async () => {
    const { makeEvent } = await import("@/testing/sampleEvents");
    const base = { phase: "answer", round: 1, seat: 0, call: "answer.1.0", att: 1 } as const;
    const events = [
      makeEvent(1, "call.started", { ...base, data: { prompt: "p" } }),
      makeEvent(2, "call.completed", { ...base, data: { chars: 5, latencyMs: 40, reasoning: "A careful thought" } }),
      makeEvent(3, "answer.submitted", { ...base, data: { text: "Final" } }),
    ];
    render(<InspectorPanel events={events} seatNames={names} locale="en" started onFilterLog={() => {}} />);
    fireEvent.click(screen.getByRole("tab", { name: "Stream" }));
    const details = document.querySelector("details.ins-thought")!;
    expect(details.hasAttribute("open")).toBe(false);
    expect(details.textContent).toContain("Thinking");
    expect(details.textContent).toContain("A careful thought");
    expect(screen.getByText("Final")).toBeTruthy();
    cleanup();
    // A recording from before reasoning opens with no thought section.
    render(<InspectorPanel events={events.map((event) => (event.type === "call.completed" ? { ...event, data: { chars: 5 } } : event))} seatNames={names} locale="en" started onFilterLog={() => {}} />);
    fireEvent.click(screen.getByRole("tab", { name: "Stream" }));
    expect(document.querySelector("details.ins-thought")).toBeNull();
  });
});

describe("inspector: the filters and the live boxes (ui-ux-v3 §4.4)", () => {
  it("a phase the log has not reached is a passive chip with a count of 0, not a struck-through one", () => {
    render(panel([]));
    const empty = [...document.querySelectorAll<HTMLElement>(".ins-chip[aria-disabled='true']")];
    expect(empty.length).toBeGreaterThan(0);
    for (const chip of empty) expect(chip.querySelector(".ins-chip__count")?.textContent).toBe("0");
    expect(empty.some((chip) => /Critique/i.test(chip.textContent ?? ""))).toBe(true);
  });

  it("the reply and the thought are follow boxes: they stay on the last line while the call runs, and stop when it ends", () => {
    const { rerender } = render(panel([stream({ text: "Close", reasoning: "Think" })]));
    for (const name of ["Reply so far", "Thinking"]) {
      expect(screen.getByRole("region", { name }).closest(".follow-box")?.getAttribute("data-follow")).toBe("true");
    }
    rerender(panel([stream({ text: "Close", reasoning: "Think", done: true })]));
    expect(screen.getByRole("region", { name: "Reply so far" }).closest(".follow-box")?.getAttribute("data-follow")).not.toBe("true");
  });
});

