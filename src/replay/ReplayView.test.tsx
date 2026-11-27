// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useEffect, type ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useStage } from "@/hall/useStage";
import { sampleEvents } from "@/testing/sampleEvents";
import { ReplayView, type ReplaySource } from "./ReplayView";
import { useReplay } from "./useReplay";

vi.mock("@/hall/CouncilHall", () => ({
  CouncilHall: ({ onSeat, pace }: { onSeat?: (seat: number) => void; pace?: number }) => (
    <div data-testid="hall" data-pace={pace}>
      <button type="button" onClick={() => onSeat?.(1)}>
        seat two
      </button>
    </div>
  ),
}));

beforeEach(() => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: false,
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

function Harness({
  onImport = () => {},
  withEvents = true,
  source = { kind: "demo", note: "recorded fixture" },
  onTestModel,
}: {
  onImport?: (file: File) => void;
  withEvents?: boolean;
  source?: ReplaySource | null;
  onTestModel?: () => void;
}): ReactElement {
  const stage = useStage(3, 2);
  const { controller, snapshot } = useReplay(stage, 3, 2);
  useEffect(() => {
    if (withEvents) controller.load(sampleEvents());
  }, [controller, withEvents]);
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
const total = sampleEvents().length;
const key = (target: Element, init: KeyboardEventInit) => fireEvent.keyDown(target, init);

describe("ReplayView", () => {
  it("opens paused on seq 0 with the banner that says no provider is called", () => {
    render(<Harness />);
    expect(position()).toContain(`seq 0 / ${total}`);
    expect(screen.getByRole("note").textContent).toContain("no provider calls");
    expect(screen.getByRole("note").textContent).toContain("recorded fixture");
    expect(screen.getByRole("toolbar", { name: "Replay" })).toBeTruthy();
    expect(screen.getByTestId("hall")).toBeTruthy();
  });

  it("→ and ← step through the log and the buttons do the same", () => {
    render(<Harness />);
    key(shell(), { key: "ArrowRight" });
    expect(position()).toContain(`seq 1 / ${total}`);
    key(shell(), { key: "ArrowRight" });
    key(shell(), { key: "ArrowRight" });
    expect(position()).toContain(`seq 3 / ${total}`);
    key(shell(), { key: "ArrowLeft" });
    expect(position()).toContain(`seq 2 / ${total}`);
    fireEvent.click(screen.getByRole("button", { name: "Step forward" }));
    expect(position()).toContain(`seq 3 / ${total}`);
    fireEvent.click(screen.getByRole("button", { name: "Step back" }));
    expect(position()).toContain(`seq 2 / ${total}`);
  });

  it("Home and End jump to the ends, Shift+→ to the next phase", () => {
    render(<Harness />);
    key(shell(), { key: "End" });
    expect(position()).toContain(`seq ${total} / ${total}`);
    key(shell(), { key: "Home" });
    expect(position()).toContain(`seq 0 / ${total}`);
    key(shell(), { key: "ArrowRight", shiftKey: true });
    expect(position()).toContain(`seq 3 / ${total}`);
    key(shell(), { key: "ArrowLeft", shiftKey: true });
    expect(position()).toContain(`seq 0 / ${total}`);
  });

  it("leaves the arrows to a field, but Alt+→ steps even from there", () => {
    render(<Harness />);
    const search = document.createElement("input");
    shell().appendChild(search);
    key(search, { key: "ArrowRight" });
    expect(position()).toContain(`seq 0 / ${total}`);
    key(search, { key: "ArrowRight", altKey: true });
    expect(position()).toContain(`seq 1 / ${total}`);
    key(search, { key: " " });
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();
  });

  it("Space plays and pauses", () => {
    vi.useFakeTimers();
    render(<Harness />);
    key(shell(), { key: " " });
    expect(screen.getByRole("button", { name: "Pause" })).toBeTruthy();
    expect(position()).toContain(`seq 1 / ${total}`);
    act(() => {
      vi.advanceTimersByTime(450);
    });
    expect(position()).toContain(`seq 2 / ${total}`);
    key(shell(), { key: " " });
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(position()).toContain(`seq 2 / ${total}`);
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

  it("the position is one coordinate: the status strip and the log follow it", () => {
    render(<Harness />);
    expect(document.querySelector(".rp-strip")?.textContent).toContain("0/");
    key(shell(), { key: "End" });
    expect(document.querySelector(".rp-strip")?.textContent).toContain("Done");
    expect(screen.getByRole("list", { name: "Standing" })).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: /Log/ }));
    const current = document.querySelector("[aria-current='step']");
    expect(current?.getAttribute("data-now")).toBe("true");
  });

  it("imports a file chosen with the button", () => {
    const onImport = vi.fn();
    render(<Harness onImport={onImport} />);
    const input = screen.getAllByTestId("import-input")[0] as HTMLInputElement;
    const file = new File(["{}"], "run.json", { type: "application/json" });
    fireEvent.change(input, { target: { files: [file] } });
    expect(onImport).toHaveBeenCalledWith(file);
  });

  it("exports through the redacted writer and says so", () => {
    const created: string[] = [];
    vi.stubGlobal("URL", { ...URL, createObjectURL: () => (created.push("blob"), "blob:x"), revokeObjectURL: () => {} });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    render(<Harness />);
    key(shell(), { key: "End" });
    fireEvent.click(within(document.querySelector(".rv-io")!).getByRole("button", { name: "Export JSON" }));
    expect(created).toEqual(["blob"]);
    expect(screen.getByText(/Exported: \d+ events/).textContent).toContain("redacted");
  });

  it("lists the shortcuts and the scope they work in", () => {
    render(<Harness />);
    expect(screen.getByText("Keyboard shortcuts")).toBeTruthy();
    expect(screen.getByText(/Shortcuts work while focus is inside the replay area/)).toBeTruthy();
  });
});

describe("ReplayView on the new stage", () => {
  it("draws the progress steps above the stage, and the run footer with the status text below it", () => {
    render(<Harness />);
    expect(screen.getByRole("list", { name: "Progress of the council" })).toBeTruthy();
    const footer = document.querySelector(".rf") as HTMLElement;
    expect(footer.querySelector(".rp-strip")?.textContent).toContain("0/");
    // A replay has no clock and no skip button.
    expect(footer.querySelector(".rf-elapsed")).toBeNull();
    expect(within(footer).queryByRole("button", { name: "Skip animation" })).toBeNull();
  });

  it("a replay plays at the design pace, a live run a little slower", () => {
    render(<Harness />);
    expect(screen.getByTestId("hall").getAttribute("data-pace")).toBe("1");
    cleanup();
    render(<Harness source={null} withEvents={false} />);
    expect(screen.getByTestId("hall").getAttribute("data-pace")).toBe("1.25");
  });

  it("a live run shows the clock; the skip button waits for a run in progress", () => {
    render(<Harness source={null} withEvents={false} />);
    expect(document.querySelector(".rf-elapsed")?.textContent).toBe("0:00");
    expect(screen.queryByRole("button", { name: "Skip animation" })).toBeNull();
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
