// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useEffect, useState, type ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useStage } from "@/hall/useStage";
import type { CouncilEvent } from "@/core/types";
import { installDialogPolyfill } from "@/testing/domHelpers";
import { makeEvent, sampleEvents } from "@/testing/sampleEvents";
import { replayOpening } from "./opening";
import { ReplayView, type ReplaySource } from "./ReplayView";
import { useReplay } from "./useReplay";

/** When true, the hall mock shows an open dialog (the seat reader sits on top of the hall in the app). */
let mockHallDialog = false;

vi.mock("@/hall/CouncilHall", () => ({
  CouncilHall: ({ onSeat, pace, live, compact, actions }: { onSeat?: (seat: number) => void; pace?: number; live?: boolean; compact?: boolean; actions?: { onDetail?: (call: string) => void } }) => (
    <div data-testid="hall" data-pace={pace} data-live={live ? "true" : undefined} data-compact={compact ? "true" : undefined}>
      <button type="button" onClick={() => onSeat?.(1)}>
        seat two
      </button>
      <button type="button" onClick={() => actions?.onDetail?.("critique.1.2")}>
        seat three details
      </button>
      {mockHallDialog ? (
        <dialog open aria-label="Seat reader">
          <button type="button">inside the reader</button>
        </dialog>
      ) : null}
    </div>
  ),
}));

/** The widths the tests ask for: a 1280 px screen (the inspector is a split panel) unless a test narrows it. */
let matching: (query: string) => boolean = (query) => query === "(min-width: 1280px)";

beforeEach(() => {
  matching = (query) => query === "(min-width: 1280px)";
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: matching(query),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** One object, as in the app: a new source each render would put the focus back on Play. */
const DEMO_SOURCE: ReplaySource = { kind: "demo", note: "recorded fixture" };

/** One array for every render: the harness loads it in an effect keyed on identity. */
const SAMPLE_EVENTS = sampleEvents();

function Harness({
  onImport = () => {},
  withEvents = true,
  source = DEMO_SOURCE,
  onTestModel,
  events = SAMPLE_EVENTS,
}: {
  onImport?: (file: File) => void;
  withEvents?: boolean;
  source?: ReplaySource | null;
  onTestModel?: () => void;
  events?: CouncilEvent[];
}): ReactElement {
  const stage = useStage(3, 2);
  const { controller, snapshot } = useReplay(stage, 3, 2);
  useEffect(() => {
    if (withEvents) controller.load(events);
  }, [controller, withEvents, events]);
  return (
    <ReplayView
      controller={controller}
      snapshot={snapshot}
      stage={stage}
      locale="en"
      seatNames={["Ada", "Bo", "Cy"]}
      refereeName={null}
      source={source}
      onExit={() => {}}
      onImportFile={onImport}
      importError={null}
      secrets={() => []}
      {...(onTestModel ? { onTestModel } : {})}
    />
  );
}

const position = () => document.querySelector(".rp-position")?.textContent ?? "";
const shell = () => document.querySelector<HTMLElement>(".rv")!;
// The counter counts steps (core events; trace is off by default), not event seq numbers.
const total = sampleEvents().filter((event) => event.cls === "core").length;
const key = (target: Element, init: KeyboardEventInit) => fireEvent.keyDown(target, init);

describe("ReplayView", () => {
  it("opens paused on step 0 with the banner that says no provider is called", () => {
    render(<Harness />);
    expect(position()).toContain(`Step 0 / ${total}`);
    expect(screen.getByRole("note").textContent).toContain("no provider calls");
    expect(screen.getByRole("note").textContent).toContain("recorded fixture");
    expect(screen.getByRole("toolbar", { name: "Replay" })).toBeTruthy();
    expect(screen.getByTestId("hall")).toBeTruthy();
  });

  it("→ and ← step through the log and the buttons do the same", () => {
    render(<Harness />);
    key(shell(), { key: "ArrowRight" });
    expect(position()).toContain(`Step 1 / ${total}`);
    key(shell(), { key: "ArrowRight" });
    key(shell(), { key: "ArrowRight" });
    expect(position()).toContain(`Step 3 / ${total}`);
    key(shell(), { key: "ArrowLeft" });
    expect(position()).toContain(`Step 2 / ${total}`);
    fireEvent.click(screen.getByRole("button", { name: "Step forward" }));
    expect(position()).toContain(`Step 3 / ${total}`);
    fireEvent.click(screen.getByRole("button", { name: "Step back" }));
    expect(position()).toContain(`Step 2 / ${total}`);
  });

  it("Home and End jump to the ends, Shift+→ to the next phase", () => {
    render(<Harness />);
    key(shell(), { key: "End" });
    expect(position()).toContain(`Step ${total} / ${total}`);
    key(shell(), { key: "Home" });
    expect(position()).toContain(`Step 0 / ${total}`);
    key(shell(), { key: "ArrowRight", shiftKey: true });
    expect(position()).toContain(`Step 3 / ${total}`);
    key(shell(), { key: "ArrowLeft", shiftKey: true });
    expect(position()).toContain(`Step 0 / ${total}`);
  });

  it("leaves the arrows to a field, but Alt+→ steps even from there", () => {
    render(<Harness />);
    const search = document.createElement("input");
    shell().appendChild(search);
    key(search, { key: "ArrowRight" });
    expect(position()).toContain(`Step 0 / ${total}`);
    key(search, { key: "ArrowRight", altKey: true });
    expect(position()).toContain(`Step 1 / ${total}`);
    key(search, { key: " " });
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();
  });

  it("Space plays and pauses", () => {
    vi.useFakeTimers();
    render(<Harness />);
    key(shell(), { key: " " });
    expect(screen.getByRole("button", { name: "Pause" })).toBeTruthy();
    expect(position()).toContain(`Step 1 / ${total}`);
    act(() => {
      vi.advanceTimersByTime(450);
    });
    expect(position()).toContain(`Step 2 / ${total}`);
    key(shell(), { key: " " });
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(position()).toContain(`Step 2 / ${total}`);
  });

  it("a hidden tab pauses a running replay", () => {
    vi.useFakeTimers();
    render(<Harness />);
    key(shell(), { key: " " });
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();
  });

  it("the position is one coordinate: the table's phase and the log follow it, and no second status line repeats it", () => {
    render(<Harness />);
    expect(document.querySelector(".rp-strip")).toBeNull();
    expect(position()).toBe(`Step 0 / ${total}`);
    key(shell(), { key: "End" });
    expect(position()).toBe(`Step ${total} / ${total}`);
    // The standing names a seat as its card does ("Amber"), not "Seat 1" and not by the model.
    const standing = screen.getByRole("list", { name: "Standing" });
    expect(standing.textContent).toMatch(/Amber|Birch|Cedar/);
    expect(standing.textContent).not.toMatch(/Seat \d/);
    fireEvent.click(screen.getByRole("tab", { name: /Log/ }));
    const current = document.querySelector("[aria-current='step']");
    expect(current?.getAttribute("data-now")).toBe("true");
  });

  it("the Log badge and its name count the same steps as the position, not every event", () => {
    // One streamed delta is trace: it is in the log, but it is not a step.
    const base = sampleEvents();
    const events = [...base.slice(0, 3), makeEvent(0, "call.delta", { round: 1, seat: 0, call: "c1", att: 1 }), ...base.slice(3)].map((event, index) => ({ ...event, seq: index + 1 }));
    expect(events.length).toBe(total + 1);
    render(<Harness events={events} />);
    const logTab = screen.getByRole("tab", { name: new RegExp(`^Log, ${total} events`) });
    expect(logTab.querySelector(".ins-count-pill")?.textContent).toBe(String(total));
    key(shell(), { key: "End" });
    expect(position()).toContain(`Step ${total} / ${total}`);
  });

  it("the Log badge's error count is taken over the same events as its total, even when a hidden trace event carries an error level (AGE-202)", () => {
    // Engine errors are core events; this stray trace event stands in for a recording that marks one as an error.
    const base = sampleEvents();
    const stray = makeEvent(0, "call.delta", { round: 1, seat: 0, call: "answer.1.0", att: 1, lvl: "error", data: { text: "x" } });
    const events = [...base.slice(0, 3), stray, ...base.slice(3)].map((event, index) => ({ ...event, seq: index + 1 }));
    const errors = events.filter((event) => event.cls === "core" && event.lvl === "error").length;
    expect(errors).toBeGreaterThan(0);
    render(<Harness events={events} />);
    const logTab = screen.getByRole("tab", { name: new RegExp(`^Log, ${total} events, ${errors} errors`) });
    const pills = logTab.querySelectorAll(".ins-count-pill");
    expect(pills[0]?.textContent).toBe(String(total));
    expect(pills[1]?.textContent?.trim()).toBe(`!${errors}`);
  });

  it("imports a file dropped on the replay (the button lives in History)", () => {
    const onImport = vi.fn();
    render(<Harness onImport={onImport} />);
    expect(screen.queryByTestId("import-input")).toBeNull();
    const file = new File(["{}"], "run.json", { type: "application/json" });
    fireEvent.dragOver(shell(), { dataTransfer: { types: ["Files"], files: [file] } });
    expect(screen.getByText("Drop the file")).toBeTruthy();
    fireEvent.drop(shell(), { dataTransfer: { types: ["Files"], files: [file] } });
    expect(onImport).toHaveBeenCalledWith(file);
  });

  it("exports through the redacted writer and says so", () => {
    const created: string[] = [];
    vi.stubGlobal("URL", { ...URL, createObjectURL: () => (created.push("blob"), "blob:x"), revokeObjectURL: () => {} });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    render(<Harness />);
    key(shell(), { key: "End" });
    fireEvent.click(within(document.querySelector(".rp-banner__tools")!).getByRole("button", { name: "Export JSON" }));
    expect(created).toEqual(["blob"]);
    expect(screen.getByText(/Exported: \d+ events/).textContent).toContain("redacted");
  });

  it("turns the export icon into a check and clears the export line after 1.2 s", () => {
    vi.useFakeTimers();
    vi.stubGlobal("URL", { ...URL, createObjectURL: () => "blob:x", revokeObjectURL: () => {} });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    render(<Harness />);
    key(shell(), { key: "End" });
    const button = within(document.querySelector(".rp-banner__tools")!).getByRole("button", { name: "Export JSON" });
    const iconClass = () => button.querySelector("svg")?.getAttribute("class") ?? "";

    fireEvent.click(button);
    expect(iconClass()).toContain("lucide-check");
    expect(document.querySelector(".rv-exported")?.textContent).toContain("Exported:");

    act(() => vi.advanceTimersByTime(1199));
    expect(iconClass()).toContain("lucide-check");
    act(() => vi.advanceTimersByTime(1));
    expect(iconClass()).toContain("lucide-download");
    expect(document.querySelector(".rv-exported")?.textContent).toBe("");
    vi.useRealTimers();
  });

  it("lists the shortcuts and the scope they work in", () => {
    render(<Harness />);
    expect(screen.getByText("Keyboard shortcuts")).toBeTruthy();
    expect(screen.getByText(/Shortcuts work while focus is inside the replay area/)).toBeTruthy();
  });
});

describe("ReplayView on the new stage", () => {
  it("draws the progress steps above the stage and says the status once: no \"Round 1/2 · Answer · 2/13 calls\" line under it (§4.7)", () => {
    render(<Harness />);
    expect(screen.getByRole("list", { name: "Progress of the council" })).toBeTruthy();
    expect(document.querySelector(".rf")).toBeNull();
    expect(document.querySelector(".rp-strip")).toBeNull();
    expect(screen.queryByText(/\d+ calls/)).toBeNull();
    // Nor does the transport bar repeat the round and the phase after the step.
    expect(screen.getByRole("toolbar", { name: "Replay" }).textContent).not.toMatch(/Round|Answer|Critique/);
    expect(screen.queryByRole("button", { name: "Skip animation" })).toBeNull();
  });

  it("a replay plays at the design pace, a live run a little slower", () => {
    render(<Harness />);
    expect(screen.getByTestId("hall").getAttribute("data-pace")).toBe("1");
    cleanup();
    render(<Harness source={null} withEvents={false} />);
    expect(screen.getByTestId("hall").getAttribute("data-pace")).toBe("1.25");
  });

  it("a replay has no clock and no live status bar", () => {
    render(<Harness />);
    expect(document.querySelector(".rf-elapsed")).toBeNull();
    expect(document.querySelector(".statusbar")).toBeNull();
    expect(document.querySelector(".runbar")).toBeNull();
  });

  it("clicking a seat on the stage filters the inspector to that seat", () => {
    render(<Harness />);
    key(shell(), { key: "End" });
    const seats = () => screen.getByRole("radiogroup", { name: /Seat/ });
    expect(within(seats()).getByRole("radio", { name: /All/ }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "seat two" }));
    expect(within(seats()).getByRole("radio", { name: /S2/ }).getAttribute("aria-checked")).toBe("true");
    expect(within(seats()).getByRole("radio", { name: /All/ }).getAttribute("aria-checked")).toBe("false");
    // The calls listed are that seat's own.
    for (const option of within(screen.getByRole("region", { name: "Calls" })).getAllByRole("option")) expect(option.textContent).toContain("S2");
  });

  it("a failed run says so in a danger banner, with the details folded and a way to Settings", () => {
    const onTestModel = vi.fn();
    const failed = sampleEvents().slice(0, 12);
    function Failed(): ReactElement {
      const stage = useStage(3, 2);
      const { controller, snapshot } = useReplay(stage, 3, 2);
      useEffect(() => {
        controller.load([...failed, { ...failed[0]!, seq: 13, type: "session.failed", data: { message: "quota exceeded" } }]);
        controller.toEnd();
      }, [controller]);
      return (
        <ReplayView
          controller={controller}
          snapshot={snapshot}
          stage={stage}
          locale="en"
          seatNames={["Ada", "Bo", "Cy"]}
          refereeName={null}
          source={{ kind: "history" }}
          onExit={() => {}}
          onImportFile={() => {}}
          importError={null}
          secrets={() => []}
          onTestModel={onTestModel}
        />
      );
    }
    render(<Failed />);
    const banner = screen.getByRole("alert");
    expect(banner.textContent).toContain("The council did not finish");
    expect(within(banner).getByText("Details")).toBeTruthy();
    fireEvent.click(within(banner).getByRole("button", { name: "Test the model in Settings" }));
    expect(onTestModel).toHaveBeenCalledTimes(1);
  });
});

describe("ReplayView: a failed seat's Details (ui-ux-v4 §4.1)", () => {
  it("opens the inspector on that seat's call", () => {
    render(<Harness />);
    key(shell(), { key: "End" });
    fireEvent.click(screen.getByRole("button", { name: "seat three details" }));
    const calls = within(screen.getByRole("region", { name: "Calls" })).getAllByRole("option");
    const picked = calls.filter((option) => option.getAttribute("aria-selected") === "true");
    expect(picked).toHaveLength(1);
    expect(picked[0]!.textContent).toContain("S3");
  });
});

describe("ReplayView: where the inspector sits (ui-ux-v2 §9.2)", () => {
  const side = () => document.querySelector<HTMLElement>("#rv-side")!;
  const toggle = () => screen.getByRole("button", { name: "Inspector" });

  it("from 1280 px it is a split panel, open at first, and the button folds it away and back", () => {
    render(<Harness />);
    expect(side().getAttribute("data-layout")).toBe("split");
    expect(side().hidden).toBe(false);
    expect(toggle().getAttribute("aria-pressed")).toBe("true");
    expect(document.querySelector(".rv-grid")?.getAttribute("data-inspector")).toBe("open");
    fireEvent.click(toggle());
    expect(side().hidden).toBe(true);
    expect(document.querySelector(".rv-grid")?.getAttribute("data-inspector")).toBe("closed");
    fireEvent.click(toggle());
    expect(side().hidden).toBe(false);
  });

  it("below 1280 px it is a drawer, closed at first; the button opens it and Esc closes it and gives the focus back", () => {
    matching = () => false;
    render(<Harness />);
    expect(side().getAttribute("data-layout")).toBe("drawer");
    expect(side().hidden).toBe(true);
    expect(toggle().getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(toggle());
    expect(side().hidden).toBe(false);
    expect(within(side()).getByRole("button", { name: "Close the inspector" })).toBeTruthy();
    fireEvent.keyDown(within(side()).getByRole("tab", { name: "Inspector" }), { key: "Escape" });
    expect(side().hidden).toBe(true);
    expect(document.activeElement).toBe(toggle());
  });

  it("the close button of the drawer closes it, and Alt+I toggles it from anywhere in the replay", () => {
    matching = () => false;
    render(<Harness />);
    fireEvent.keyDown(shell(), { key: "i", code: "KeyI", altKey: true });
    expect(side().hidden).toBe(false);
    fireEvent.click(within(side()).getByRole("button", { name: "Close the inspector" }));
    expect(side().hidden).toBe(true);
    fireEvent.keyDown(shell(), { key: "i", code: "KeyI", altKey: true });
    expect(side().hidden).toBe(false);
    fireEvent.keyDown(shell(), { key: "i", code: "KeyI", altKey: true });
    expect(side().hidden).toBe(true);
  });

  it("Esc closes the drawer from the playback bar too, and a field keeps its own Esc", () => {
    matching = () => false;
    render(<Harness />);
    fireEvent.click(toggle());
    expect(side().hidden).toBe(false);
    // Focus on the play button, outside the drawer.
    const play = document.querySelector<HTMLElement>(".rp-play")!;
    play.focus();
    fireEvent.keyDown(play, { key: "Escape" });
    expect(side().hidden).toBe(true);
    expect(document.activeElement).toBe(toggle());

    fireEvent.click(toggle());
    const field = document.createElement("input");
    shell().appendChild(field);
    fireEvent.keyDown(field, { key: "Escape" });
    expect(side().hidden).toBe(false);
    field.remove();
  });

  it("Alt+I that opens the drawer moves focus into it; Esc then closes it and gives the focus back", () => {
    matching = () => false;
    render(<Harness />);
    fireEvent.keyDown(shell(), { key: "i", code: "KeyI", altKey: true });
    expect(side().hidden).toBe(false);
    expect(side().contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(side().hidden).toBe(true);
    expect(document.activeElement).toBe(toggle());
  });

  it("clicking a seat opens the drawer on that seat", () => {
    matching = () => false;
    render(<Harness />);
    key(shell(), { key: "End" });
    expect(side().hidden).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "seat two" }));
    expect(side().hidden).toBe(false);
    expect(within(screen.getByRole("radiogroup", { name: /Seat/ })).getByRole("radio", { name: /S2/ }).getAttribute("aria-checked")).toBe("true");
  });

  it("on a phone there is no button: the stage, the inspector and the log are tabs", () => {
    matching = (query) => query === "(max-width: 767px)";
    render(<Harness />);
    expect(screen.queryByRole("button", { name: "Inspector" })).toBeNull();
    expect(screen.getByRole("tab", { name: "Inspector" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Hall" })).toBeTruthy();
  });
});

describe("ReplayView narrow ⋯ menu", () => {
  const phone = (query: string) => query === "(max-width: 767px)" || query === "(max-width: 639px)";

  function openMenu(): { menu: HTMLDetailsElement; summary: HTMLElement } {
    const menu = document.querySelector<HTMLDetailsElement>("details.rp-menu");
    if (!menu) throw new Error("no menu");
    const summary = menu.querySelector("summary") as HTMLElement;
    menu.open = true;
    return { menu, summary };
  }

  it("closes after an action and gives the focus back to ⋯", () => {
    matching = phone;
    render(<Harness />);
    for (const name of ["To end", "To start", "Export JSON"]) {
      const { menu, summary } = openMenu();
      fireEvent.click(within(menu).getByRole("button", { name }));
      expect(menu.open).toBe(false);
      expect(document.activeElement).toBe(summary);
    }
  });

  it("closes after a speed change", () => {
    matching = phone;
    render(<Harness />);
    const { menu } = openMenu();
    const select = within(menu).getByRole("combobox");
    const other = Array.from((select as HTMLSelectElement).options).find((option) => !option.selected);
    fireEvent.change(select, { target: { value: other?.value } });
    expect(menu.open).toBe(false);
  });

  it("closes on Escape and on a press outside it", () => {
    matching = phone;
    render(<Harness />);
    let { menu, summary } = openMenu();
    fireEvent.keyDown(within(menu).getByRole("button", { name: "To start" }), { key: "Escape" });
    expect(menu.open).toBe(false);
    expect(document.activeElement).toBe(summary);
    ({ menu, summary } = openMenu());
    fireEvent.pointerDown(document.body);
    expect(menu.open).toBe(false);
    fireEvent.pointerDown(summary);
    expect(menu.open).toBe(false);
  });
});

/** A live session: no source, a stage that is fed by hand. */
const NO_EVENTS: CouncilEvent[] = [];
function LiveHarness({
  events = NO_EVENTS,
  question = "Should a small city close its main street to cars on weekends?",
  inspectorPref,
  onInspectorPref,
  onStop,
}: {
  events?: CouncilEvent[];
  question?: string;
  inspectorPref?: boolean;
  onInspectorPref?: (open: boolean) => void;
  onStop?: () => void;
}): ReactElement {
  const stage = useStage(3, 2);
  const { push, flush } = stage;
  const { controller, snapshot } = useReplay(stage, 3, 2);
  useEffect(() => {
    for (const event of events) push(event);
    flush();
  }, [events, push, flush]);
  return (
    <ReplayView
      controller={controller}
      snapshot={snapshot}
      stage={stage}
      locale="en"
      seatNames={["Ada", "Bo", "Cy"]}
      refereeName={null}
      source={null}
      onImportFile={() => {}}
      importError={null}
      secrets={() => []}
      question={question}
      {...(inspectorPref === undefined ? {} : { inspectorPref })}
      {...(onInspectorPref ? { onInspectorPref } : {})}
      {...(onStop ? { onStop } : {})}
    />
  );
}

/** The events up to the first critique: the council is running. */
const RUNNING = (() => {
  const all = sampleEvents();
  const at = all.findIndex((event) => event.type === "phase.started" && event.phase === "critique");
  return all.slice(0, at + 1);
})();

describe("ReplayView: a live session (ui-ux-v3 §4.3)", () => {
  const side = () => document.querySelector<HTMLElement>("#rv-side")!;
  const toggle = () => screen.getByRole("button", { name: "Inspector" });

  it("has no replay controls: no toolbar, no footer, no standing, no shortcuts list, no export", () => {
    render(<LiveHarness events={RUNNING} />);
    expect(screen.queryByRole("toolbar")).toBeNull();
    expect(document.querySelector(".rf")).toBeNull();
    expect(document.querySelector(".rp-help")).toBeNull();
    expect(document.querySelector(".rv-standing")).toBeNull();
    expect(screen.queryByText("Keyboard shortcuts")).toBeNull();
    expect(screen.queryByRole("button", { name: "Export" })).toBeNull();
    expect(screen.getByTestId("hall").getAttribute("data-live")).toBe("true");
  });

  it("keeps the question in view on one line, and opens all of it on demand", () => {
    render(<LiveHarness events={RUNNING} />);
    const bar = screen.getByRole("group", { name: "Question" });
    expect(bar.textContent).toContain("Should a small city close its main street");
    const more = within(bar).getByRole("button", { name: "Show the whole question" });
    expect(more.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(more);
    expect(document.querySelector(".runbar__q")?.getAttribute("data-open")).toBe("true");
    expect(within(bar).getByRole("button", { name: "Fold the question" }).getAttribute("aria-expanded")).toBe("true");
  });

  it("the status bar says the whole session in one line, and offers 'Skip animation' only while it runs", () => {
    render(<LiveHarness />);
    const idle = screen.getByRole("group", { name: "Session status" });
    expect(idle.textContent).toContain("The council is getting ready");
    expect(within(idle).queryByRole("button", { name: "Skip animation" })).toBeNull();
    cleanup();
    render(<LiveHarness events={RUNNING} />);
    const bar = screen.getByRole("group", { name: "Session status" });
    expect(bar.querySelector(".statusbar__text")?.textContent).toMatch(/^Round 1\/2 · Critique · \d\/3 seats done$/);
    expect(within(bar).getByRole("button", { name: "Skip animation" })).toBeTruthy();
  });

  it("the steps are labelled in one line", () => {
    render(<LiveHarness events={RUNNING} />);
    const steps = screen.getByRole("list", { name: "Progress of the council" });
    expect(within(steps).getAllByRole("listitem")).toHaveLength(5);
    expect(steps.querySelector('[aria-current="step"] .ps-label')?.textContent).toBe("Critique");
  });

  it("opens with the inspector closed and the arrows do nothing; the toggle is a pressed button", () => {
    render(<LiveHarness events={RUNNING} />);
    expect(side().hidden).toBe(true);
    expect(toggle().getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByTestId("hall").getAttribute("data-compact")).toBeNull();
    key(shell(), { key: "ArrowRight" });
    key(shell(), { key: "End" });
    expect(screen.queryByRole("toolbar")).toBeNull();
  });

  it("opening it narrows the cards and is remembered; closing it is remembered too", () => {
    const remember = vi.fn();
    render(<LiveHarness events={RUNNING} onInspectorPref={remember} />);
    fireEvent.click(toggle());
    expect(side().hidden).toBe(false);
    expect(screen.getByTestId("hall").getAttribute("data-compact")).toBe("true");
    expect(remember).toHaveBeenLastCalledWith(true);
    fireEvent.click(toggle());
    expect(side().hidden).toBe(true);
    expect(remember).toHaveBeenLastCalledWith(false);
  });

  it("starts open when the last pick was open, on a screen with room for a split panel", () => {
    render(<LiveHarness events={RUNNING} inspectorPref />);
    expect(side().hidden).toBe(false);
    expect(toggle().getAttribute("aria-pressed")).toBe("true");
  });

  it("a drawer is never opened by the remembered pick, and opening one is not remembered", () => {
    matching = () => false;
    const remember = vi.fn();
    render(<LiveHarness events={RUNNING} inspectorPref onInspectorPref={remember} />);
    expect(side().hidden).toBe(true);
    fireEvent.click(toggle());
    expect(side().hidden).toBe(false);
    expect(remember).not.toHaveBeenCalled();
  });

  it("clicking a seat opens the inspector on that seat without remembering a pick", () => {
    const remember = vi.fn();
    render(<LiveHarness events={RUNNING} onInspectorPref={remember} />);
    fireEvent.click(screen.getByRole("button", { name: "seat two" }));
    expect(side().hidden).toBe(false);
    expect(remember).not.toHaveBeenCalled();
  });

  it("on a phone: the run bar, a one-line step strip and the tabs stick together; Hall is the first tab; the status bar is pinned", () => {
    matching = (query) => query === "(max-width: 767px)" || query === "(max-width: 639px)";
    render(<LiveHarness events={RUNNING} />);
    const head = document.querySelector<HTMLElement>(".rv-head")!;
    expect(head.querySelector(".runbar")).not.toBeNull();
    expect(head.querySelector(".ps-strip__count")?.textContent).toBe("2/5 · Critique");
    expect(within(head).getByRole("tab", { name: "Hall" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.queryByRole("button", { name: "Inspector" })).toBeNull();
    expect(shell().querySelector(":scope > .statusbar")).not.toBeNull();
    expect(screen.queryByRole("toolbar")).toBeNull();
  });
});

describe("ReplayView: stopping a live session (ui-ux-v3 §4.3)", () => {
  beforeEach(installDialogPolyfill);

  it("has a Stop button in the run bar, and asks first; focus starts on Keep going", () => {
    const onStop = vi.fn();
    render(<LiveHarness events={RUNNING} onStop={onStop} />);
    fireEvent.click(within(document.querySelector<HTMLElement>(".runbar")!).getByRole("button", { name: "Stop" }));
    const dialog = screen.getByRole("dialog", { hidden: true });
    expect(dialog.textContent).toContain("Stop the session?");
    expect(dialog.textContent).toContain("Finished answers are saved.");
    expect(onStop).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Keep going" }));
    expect(onStop).not.toHaveBeenCalled();
  });

  it("confirming stops once, and the button then says it is stopping", async () => {
    const onStop = vi.fn();
    render(<LiveHarness events={RUNNING} onStop={onStop} />);
    const runbar = document.querySelector<HTMLElement>(".runbar")!;
    fireEvent.click(within(runbar).getByRole("button", { name: "Stop" }));
    const dialog = screen.getByRole("dialog", { hidden: true });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Stop" }));
    });
    expect(onStop).toHaveBeenCalledTimes(1);
    expect(within(runbar).getByRole("button", { name: "Stopping…" })).toBeTruthy();
  });

  it("is on the status bar on a phone", () => {
    matching = (query) => query === "(max-width: 767px)" || query === "(max-width: 639px)";
    render(<LiveHarness events={RUNNING} onStop={() => {}} />);
    expect(within(screen.getByRole("group", { name: "Session status" })).getByRole("button", { name: "Stop" })).toBeTruthy();
    expect(document.querySelector(".runbar")?.querySelector(".runbar__slot button")).toBeNull();
  });

  it("is not offered once the session is over, in a replay, or when nobody can stop it", () => {
    render(<LiveHarness events={RUNNING} />);
    expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
    cleanup();
    render(<LiveHarness events={sampleEvents()} onStop={() => {}} />);
    expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
    cleanup();
    render(<Harness />);
    expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
  });

  it("a stopped session ends in a neutral banner with the count, not in a danger one", () => {
    const failed = makeEvent(900, "session.failed", { lvl: "error", data: { message: "answer.1.2 failed: Cancelled" } });
    const all = [...RUNNING, failed];
    function Fed(): ReactElement {
      const stage = useStage(3, 2);
      const { controller, snapshot } = useReplay(stage, 3, 2);
      const { push, flush } = stage;
      useEffect(() => {
        controller.startLive();
        for (const event of all) {
          push(event);
          controller.pushLive(event);
        }
        flush();
      }, [controller, push, flush]);
      return (
        <ReplayView
          controller={controller}
          snapshot={snapshot}
          stage={stage}
          locale="en"
          seatNames={["Ada", "Bo", "Cy"]}
          refereeName={null}
          source={null}
          onImportFile={() => {}}
          importError={null}
          secrets={() => []}
          question="Q?"
          onStop={() => {}}
        />
      );
    }
    render(<Fed />);
    const banner = screen.getByText(/You stopped the session/);
    expect(banner.textContent).toBe("You stopped the session · 3/3 answers finished");
    expect(banner.closest("[role=alert]")).toBeNull();
    expect(screen.queryByText(/Session stopped:/)).toBeNull();
  });
});

describe("ReplayView: keys pressed inside a dialog", () => {
  afterEach(() => {
    mockHallDialog = false;
  });

  it("do not move the replay; the same keys outside the dialog still do", () => {
    mockHallDialog = true;
    render(<Harness />);
    const inside = screen.getByRole("button", { name: "inside the reader" });
    expect(position()).toContain("Step 0 /");

    // Checked after each key: a replay that moved and came back would otherwise pass.
    for (const init of [{ key: "ArrowRight" }, { key: "End" }, { key: " " }, { key: "ArrowLeft" }, { key: "Home" }]) {
      key(inside, init);
      expect(position()).toContain("Step 0 /");
    }

    key(shell(), { key: "ArrowRight" });
    expect(position()).toContain("Step 1 /");
  });
});

/** As the app does it: the log is loaded at its opening before the view is on screen. */
function OpenedHarness({ events, source }: { events: CouncilEvent[]; source: ReplaySource }): ReactElement {
  const stage = useStage(3, 2);
  const { controller, snapshot } = useReplay(stage, 3, 2);
  useState(() => {
    controller.load(events, { at: replayOpening(events, source.kind) });
    return true;
  });
  return (
    <ReplayView
      controller={controller}
      snapshot={snapshot}
      stage={stage}
      locale="en"
      seatNames={["Ada", "Bo", "Cy"]}
      refereeName={null}
      source={source}
      onExit={() => {}}
      onImportFile={() => {}}
      importError={null}
      secrets={() => []}
    />
  );
}

const FINISHED: ReplaySource = { kind: "history" };
const SAMPLE: ReplaySource = { kind: "demo", note: "recorded fixture" };

describe("ReplayView: where it opens (ui-ux-v3 §4.7)", () => {
  it("a finished session opens paused on its last step, with the final standing, and Play says Restart", () => {
    render(<OpenedHarness events={SAMPLE_EVENTS} source={FINISHED} />);
    expect(position()).toBe(`Step ${total} / ${total}`);
    expect(screen.getByRole("list", { name: "Standing" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Restart" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "To start" }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("button", { name: "Step forward" }).hasAttribute("disabled")).toBe(true);
  });

  it("a failed session opens on the call that failed", () => {
    const base = sampleEvents().slice(0, 12);
    const failedCall = makeEvent(13, "call.failed", { round: 1, phase: "answer", seat: 1, call: "answer.1.1", att: 1, lvl: "error", data: { message: "HTTP 401" } });
    const failedSession = makeEvent(14, "session.failed", { lvl: "error", data: { message: "answer.1.1 failed: HTTP 401" } });
    render(<OpenedHarness events={[...base, failedCall, failedSession]} source={FINISHED} />);
    expect(position()).toBe("Step 13 / 14");
  });

  it("the sample record opens at its start and plays by itself; leaving the view pauses it", () => {
    vi.useFakeTimers();
    const view = render(<OpenedHarness events={SAMPLE_EVENTS} source={SAMPLE} />);
    expect(screen.getByRole("button", { name: "Pause" })).toBeTruthy();
    expect(position()).toBe(`Step 1 / ${total}`);
    act(() => {
      vi.advanceTimersByTime(450);
    });
    expect(position()).toBe(`Step 2 / ${total}`);
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    view.unmount();
    // Nothing keeps stepping a replay nobody is looking at.
    expect(vi.getTimerCount()).toBe(0);
  });

  it("a saved session does not play by itself", () => {
    vi.useFakeTimers();
    render(<OpenedHarness events={SAMPLE_EVENTS} source={{ kind: "file", name: "run.json" }} />);
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(position()).toBe(`Step ${total} / ${total}`);
  });

  it("the banner reads Sample record, not Demo recording", () => {
    render(<OpenedHarness events={SAMPLE_EVENTS} source={SAMPLE} />);
    expect(screen.getByRole("note").textContent).toContain("Replay · Sample record · no provider calls");
  });
});

describe("ReplayView: the banner", () => {
  it("carries the inspector toggle and the export beside Exit, so the stage keeps its height", () => {
    render(<OpenedHarness events={SAMPLE_EVENTS} source={SAMPLE} />);
    const tools = document.querySelector<HTMLElement>(".rp-banner__tools")!;
    expect(within(tools).getByRole("button", { name: "Inspector" })).toBeTruthy();
    expect(within(tools).getByRole("button", { name: "Export JSON" })).toBeTruthy();
    expect(document.querySelector(".rv-top")).toBeNull();
  });

  it("on a phone it is one line: no tools, and the 'no provider calls' and sample-data pieces are screen-reader only", () => {
    matching = (query) => query === "(max-width: 767px)" || query === "(max-width: 639px)";
    render(<OpenedHarness events={SAMPLE_EVENTS} source={{ kind: "demo", note: "cursor-agent composer-2.5" }} />);
    const banner = document.querySelector<HTMLElement>(".rp-banner")!;
    expect(banner.querySelector(".rp-banner__tools")).toBeNull();
    expect(banner.querySelector(".rp-banner__calls")?.textContent).toContain("no provider calls");
    expect(banner.querySelector(".rp-banner__note")?.textContent).toContain("composer-2.5");
    expect(within(banner).getByRole("button", { name: "Exit" })).toBeTruthy();
  });

  it("the ranking and the shortcuts share one footer row", () => {
    render(<OpenedHarness events={SAMPLE_EVENTS} source={SAMPLE} />);
    const foot = document.querySelector<HTMLElement>(".rv-foot")!;
    expect(foot.querySelector(".rp-help")).toBeTruthy();
  });
});

describe("ReplayView: the transport bar (ui-ux-v3 §4.7)", () => {
  const toolbar = () => screen.getByRole("toolbar", { name: "Replay" });
  const iconOf = (button: HTMLElement) => button.querySelector("svg")?.getAttribute("class") ?? "";

  it("has five buttons with an icon of their own, so Play and Next step never look alike", () => {
    render(<Harness />);
    const names = ["To start", "Step back", "Play", "Step forward", "To end"];
    const icons = names.map((name) => iconOf(within(toolbar()).getByRole("button", { name })));
    expect(icons.map((icon) => icon.match(/lucide-[a-z-]+/)?.[0])).toEqual(["lucide-skip-back", "lucide-step-back", "lucide-play", "lucide-step-forward", "lucide-skip-forward"]);
    expect(new Set(icons).size).toBe(5);
  });

  it("Play turns into Pause in the same button, with the same classes: the bar does not move", () => {
    render(<Harness />);
    const play = within(toolbar()).getByRole("button", { name: "Play" });
    const before = play.className;
    expect(before).toContain("rp-play");
    fireEvent.click(play);
    const pause = within(toolbar()).getByRole("button", { name: "Pause" });
    expect(pause).toBe(play);
    expect(pause.className).toBe(before);
    expect(iconOf(pause)).toContain("lucide-pause");
    // The position and the speed are in the same row after it, and the toolbar has no wrapping row of its own.
    expect(toolbar().querySelector(".rp-position")?.textContent).toMatch(/^Step \d+ \/ \d+$/);
    expect(toolbar().querySelector(".rp-speed")).not.toBeNull();
  });

  it("on a phone it is three buttons (Previous, Play, Next) and a ⋯ menu with Start, End and Speed", () => {
    matching = (query) => query === "(max-width: 767px)" || query === "(max-width: 639px)";
    render(<Harness />);
    const buttons = within(toolbar()).getAllByRole("button");
    expect(buttons.map((button) => button.textContent)).toEqual(["Step back", "Play", "Step forward", "To start", "To end", "Export JSON"]);
    expect(toolbar().querySelectorAll(".rp-transport button")).toHaveLength(3);
    expect(toolbar().querySelector(":scope > .rp-speed")).toBeNull();
    const menu = toolbar().querySelector("details.rp-menu") as HTMLElement;
    expect(within(menu).getByRole("button", { name: "To start", hidden: true })).toBeTruthy();
    expect(within(menu).getByRole("combobox", { hidden: true })).toBeTruthy();
    expect(toolbar().querySelectorAll(".rp-label")).toHaveLength(0);
  });

  it("a replay opens on the Hall tab on a phone", () => {
    matching = (query) => query === "(max-width: 767px)" || query === "(max-width: 639px)";
    render(<Harness />);
    expect(screen.getByRole("tab", { name: "Hall" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("tab", { name: "Inspector" }).getAttribute("aria-selected")).toBe("false");
    expect(document.querySelector(".rv")?.getAttribute("data-tab")).toBe("hall");
  });
});
