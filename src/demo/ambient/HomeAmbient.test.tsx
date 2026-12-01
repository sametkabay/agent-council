// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { translate, type MessageKey } from "@/i18n";
import { installMatchMedia } from "@/testing/domHelpers";
import { HomeAmbient, WIDE_QUERY } from "./HomeAmbient.tsx";
import { AMBIENT_SCENARIOS } from "./script";
import { scenarioDuration } from "./timeline";

const t = (key: MessageKey, vars?: Record<string, string | number>) => translate("en", key, vars);

/** A hand-driven animation-frame clock: `run(ms)` plays that many milliseconds, 100 at a time. */
let queue = new Map<number, (now: number) => void>();
let nextId = 1;
let now = 0;
function run(ms: number): void {
  for (let spent = 0; spent < ms; spent += 100) {
    now += 100;
    const due = [...queue.values()];
    queue = new Map();
    act(() => {
      for (const callback of due) callback(now);
    });
  }
}

beforeEach(() => {
  queue = new Map();
  now = 0;
  sessionStorage.clear();
  document.documentElement.removeAttribute("data-motion");
  vi.stubGlobal("requestAnimationFrame", (callback: (at: number) => void) => {
    queue.set(nextId, callback);
    return nextId++;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => queue.delete(id));
  installMatchMedia({ [WIDE_QUERY]: true });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function home(props: Partial<Parameters<typeof HomeAmbient>[0]> = {}) {
  const handlers = { onAddModel: vi.fn(), onDone: vi.fn() };
  render(<HomeAmbient t={t} locale="en" {...handlers} {...props} />);
  return handlers;
}

const phase = () => screen.getByTestId("ambient-stage").getAttribute("data-phase");
const idea = () => screen.getByTestId("ambient-card-0").textContent;

describe("HomeAmbient", () => {
  it("plays by itself: the question, a caption and four seats, and no score, rank, log or counter", () => {
    home();
    run(6000);
    expect(screen.getByTestId("ambient-question").textContent).not.toBe("");
    expect(screen.getByTestId("ambient-caption").textContent).not.toBe("");
    for (const seat of [0, 1, 2, 3]) expect(screen.getByTestId(`ambient-seat-${seat}`)).toBeTruthy();
    expect(screen.getByRole("img", { name: /Demo/ })).toBeTruthy();
    const root = screen.getByTestId("home-ambient");
    expect(root.querySelector('[data-testid*="score" i], [data-testid*="rank" i], [data-testid*="log" i], [data-testid*="counter" i]')).toBeNull();
    expect(/score|rank|points/i.test(root.textContent ?? "")).toBe(false);
  });

  it("goes through every phase and, after the last, begins the next scenario without stopping", () => {
    home();
    const phases = new Set<string>();
    const questions = new Set<string>();
    for (let spent = 0; spent < 150_000; spent += 500) {
      run(500);
      phases.add(phase() ?? "");
      questions.add(screen.getByTestId("ambient-question").textContent ?? "");
    }
    for (const name of ["thinking", "writing", "reading", "noting", "revising", "round2", "converging"]) expect(phases.has(name)).toBe(true);
    expect(questions.size).toBeGreaterThanOrEqual(4);
  }, 30_000);

  it("Pause freezes the scene and the choice is kept for the tab", () => {
    const first = render(<HomeAmbient t={t} locale="en" onAddModel={vi.fn()} onDone={vi.fn()} />);
    run(9000);
    const pause = screen.getByTestId("ambient-pause");
    expect(pause.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(pause);
    expect(pause.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("home-ambient").getAttribute("data-paused")).toBe("true");
    run(100);
    const frozen = idea();
    run(8000);
    expect(idea()).toBe(frozen);
    expect(sessionStorage.getItem("agent-council:ambient-paused")).toBe("1");

    first.unmount();
    render(<HomeAmbient t={t} locale="en" onAddModel={vi.fn()} onDone={vi.fn()} />);
    expect(screen.getByTestId("ambient-pause").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByTestId("ambient-pause"));
    expect(sessionStorage.getItem("agent-council:ambient-paused")).toBeNull();
  });

  it("the welcome card adds a model and explains how it works", () => {
    const handlers = home();
    fireEvent.click(screen.getByRole("button", { name: "Add a model" }));
    expect(handlers.onAddModel).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "How does it work?" }));
    expect(screen.getAllByRole("listitem").length).toBeGreaterThanOrEqual(3);
  });

  it("three seats on a phone", () => {
    installMatchMedia({ [WIDE_QUERY]: false });
    home();
    run(1000);
    expect(screen.getByTestId("ambient-stage").getAttribute("data-layout")).toBe("stack");
    expect(screen.queryByTestId("ambient-seat-3")).toBeNull();
    expect(screen.getByTestId("ambient-seat-2")).toBeTruthy();
  });

  it("with reduced motion it is a slide show: no ring, no cursor, and the slides change", () => {
    document.documentElement.setAttribute("data-motion", "reduce");
    home();
    const stage = screen.getByTestId("ambient-stage");
    expect(stage.getAttribute("data-slide")).toBe("true");
    expect(screen.getByTestId("home-ambient").getAttribute("data-reduced")).toBe("true");
    const seen = new Set<string | null>();
    for (let spent = 0; spent < 26_000; spent += 500) {
      run(500);
      seen.add(phase());
      expect(document.querySelector('.seat-unit__avatar[data-ring="true"]')).toBeNull();
      expect(document.querySelector(".ambient__cursor")).toBeNull();
    }
    expect(seen.size).toBeGreaterThanOrEqual(4);
  });

  describe("watched on purpose (a model exists)", () => {
    it("has no welcome card, a Close button, and ends itself after one pass", () => {
      const handlers = home({ once: true });
      expect(screen.queryByTestId("home-welcome")).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Close the demo" }));
      expect(handlers.onDone).toHaveBeenCalledTimes(1);
    });

    it("calls onDone once, after the first scenario has played through", () => {
      vi.spyOn(Math, "random").mockReturnValue(0);
      const handlers = home({ once: true });
      const length = scenarioDuration(AMBIENT_SCENARIOS[0]!, "en", 4);
      run(length - 1000);
      expect(handlers.onDone).not.toHaveBeenCalled();
      run(2500);
      expect(handlers.onDone).toHaveBeenCalledTimes(1);
      run(5000);
      expect(handlers.onDone).toHaveBeenCalledTimes(1);
      vi.restoreAllMocks();
    });
  });

  it("marks itself while fading out for the first model", () => {
    home({ leaving: true });
    expect(screen.getByTestId("home-ambient").getAttribute("data-leaving")).toBe("true");
  });
});
