// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState, type ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CouncilEvent } from "@/core/types";
import { makeEvent, sampleEvents } from "@/testing/sampleEvents";
import { LogView } from "./LogView";
import { DEFAULT_LOG_FILTER, type LogUiFilter } from "./logUi";

afterEach(cleanup);

interface HarnessProps {
  events: readonly CouncilEvent[];
  live?: boolean;
  currentSeq?: number;
  onGoToStep?: (seq: number) => void;
  initial?: Partial<LogUiFilter>;
}

function Harness({ events, live = false, currentSeq = 0, onGoToStep = () => {}, initial = {} }: HarnessProps): ReactElement {
  const [filter, setFilter] = useState<LogUiFilter>({ ...DEFAULT_LOG_FILTER, ...initial });
  const [trace, setTrace] = useState(false);
  return (
    <LogView
      events={events}
      filter={filter}
      onFilter={setFilter}
      currentSeq={currentSeq}
      live={live}
      atLive={live}
      includeTrace={trace}
      onIncludeTrace={setTrace}
      seatNames={["Ada", "Bo", "Cy"]}
      locale="en"
      onGoToStep={onGoToStep}
      onOpenInInspector={() => {}}
    />
  );
}

const rowsShown = () => screen.queryAllByRole("row").filter((row) => row.hasAttribute("data-index"));
const count = () => screen.getByRole("status").textContent ?? "";

describe("LogView", () => {
  const events = sampleEvents();

  it("lists the events of a session with the count of what the filters leave", () => {
    render(<Harness events={events} />);
    expect(count()).toContain(`${events.length} / ${events.length} events`);
    expect(rowsShown().length).toBeGreaterThan(5);
    expect(screen.getByRole("table").getAttribute("aria-rowcount")).toBe(String(events.length + 1));
  });

  it("combines level, seat and round filters, and a chip takes each one off", () => {
    expect(events.some((event) => event.lvl === "warn")).toBe(true);
    render(<Harness events={events} />);
    const levels = screen.getByRole("group", { name: "Level" });

    fireEvent.click(within(levels).getByRole("button", { name: "warn" }));
    const afterWarnToggle = events.filter((event) => event.lvl === "info" || event.lvl === "error").length;
    expect(count()).toContain(`${afterWarnToggle} matches`);

    fireEvent.click(within(screen.getByRole("group", { name: "Seat" })).getByRole("button", { name: /S1/ }));
    const seatOne = events.filter((event) => (event.lvl === "info" || event.lvl === "error") && event.seat === 0).length;
    expect(count()).toContain(`${seatOne} matches`);

    fireEvent.click(within(screen.getByRole("group", { name: "Round" })).getByRole("button", { name: "2" }));
    const roundTwo = events.filter((event) => (event.lvl === "info" || event.lvl === "error") && event.seat === 0 && event.round === 2).length;
    expect(count()).toContain(`${roundTwo} matches`);

    fireEvent.click(screen.getByRole("button", { name: "Remove Round: 2 filter" }));
    expect(count()).toContain(`${seatOne} matches`);
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(count()).toContain(`${events.length} / ${events.length} events`);
  });

  it("searches the type, the call and the data, with the hit marked in the row", async () => {
    render(<Harness events={events} />);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "scores.computed" } });
    const wanted = events.filter((event) => `${event.type}\n${event.call ?? ""}\n${JSON.stringify(event.data)}`.toLowerCase().includes("scores.computed")).length;
    expect(wanted).toBeGreaterThan(0);
    await waitFor(() => expect(count()).toContain(`${wanted} matches`));
    cleanup();
    const noisy = [makeEvent(1, "log", { data: { msg: "Hello World" } }), makeEvent(2, "log", { data: { msg: "other" } })];
    render(<Harness events={noisy} />);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "hello" } });
    await waitFor(() => expect(count()).toContain("1 matches"));
    expect(document.querySelector("mark.hit")?.textContent?.toLowerCase()).toBe("hello");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "zzz-no-such-text" } });
    await waitFor(() => expect(screen.getByText("No events match these filters.")).toBeTruthy());
  });

  it("only draws the rows near the window, however long the log is", () => {
    const many = Array.from({ length: 10_000 }, (_, index) => makeEvent(index + 1, "log", { data: { msg: `line ${index}` } }));
    render(<Harness events={many} />);
    expect(rowsShown().length).toBeLessThanOrEqual(40);
    expect(screen.getByRole("table").getAttribute("aria-rowcount")).toBe("10001");
    const first = rowsShown()[0]!;
    expect(first.getAttribute("aria-rowindex")).toMatch(/^\d+$/);
    expect(count()).toContain("10000 / 10000 events");
  });

  it("is a live log: scrolling away stops following and new events are counted", () => {
    const many = Array.from({ length: 200 }, (_, index) => makeEvent(index + 1, "log", { data: { msg: `line ${index}` } }));
    const { rerender } = render(<Harness events={many} live currentSeq={200} />);
    const follow = screen.getByRole("switch", { name: /Follow/ });
    expect(follow.getAttribute("aria-checked")).toBe("true");
    const scroller = document.querySelector<HTMLElement>(".ins-scroller")!;
    act(() => {
      scroller.scrollTop = 40;
      fireEvent.scroll(scroller);
    });
    expect(screen.getByRole("switch", { name: /Follow/ }).getAttribute("aria-checked")).toBe("false");
    const more = [...many, ...Array.from({ length: 3 }, (_, index) => makeEvent(201 + index, "log", { data: { msg: "new" } }))];
    rerender(<Harness events={more} live currentSeq={200} />);
    const jump = screen.getByRole("button", { name: "+3 new · jump to end" });
    fireEvent.click(jump);
    expect(screen.getByRole("switch", { name: /Follow/ }).getAttribute("aria-checked")).toBe("true");
    expect(screen.queryByRole("button", { name: /jump to end/ })).toBeNull();
  });

  it("opens a detail with the redacted text, and goes to the step", () => {
    const go = vi.fn();
    const leak = makeEvent(1, "log", { lvl: "warn", data: { msg: "[REDACTED] was removed" } });
    render(<Harness events={[leak]} onGoToStep={go} />);
    fireEvent.click(rowsShown()[0]!);
    const detail = screen.getByRole("region", { name: "Event detail" });
    expect(within(detail).getByRole("button", { name: "Go to this step" })).toBeTruthy();
    fireEvent.click(within(detail).getByRole("button", { name: "Go to this step" }));
    expect(go).toHaveBeenCalledWith(1);
    expect(document.querySelector("mark.redacted")).not.toBeNull();
  });

  it("a log with no events offers nothing but the empty state", () => {
    render(<Harness events={[]} />);
    expect(screen.getByText("No events yet.")).toBeTruthy();
    expect(rowsShown()).toHaveLength(0);
  });

  it("trace stays out of the list until it is asked for, and is disabled when the log has none", () => {
    const withTrace = [...events.slice(0, 3), makeEvent(500, "call.delta", { call: "answer.1.0", data: { text: "x" } })];
    const { unmount } = render(<Harness events={withTrace} />);
    const box = screen.getByRole("checkbox", { name: "Include trace" }) as HTMLInputElement;
    expect(count()).toContain("3 / 3 events");
    fireEvent.click(box);
    expect(count()).toContain("4 / 4 events");
    unmount();
    render(<Harness events={events.slice(0, 3)} />);
    expect((screen.getByRole("checkbox", { name: "Include trace" }) as HTMLInputElement).disabled).toBe(true);
  });
});
