// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { translate, type MessageKey } from "@/i18n";
import { AmbientStage } from "./AmbientStage.tsx";
import type { AmbientLayout } from "./geometry";
import { AMBIENT_SCENARIOS } from "./script";
import { ambientFrame, BEAT, type AmbientFrame } from "./timeline";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const scenario = AMBIENT_SCENARIOS[0]!;
const t = (key: MessageKey, vars?: Record<string, string | number>) => translate("en", key, vars);

function firstAt(phase: AmbientFrame["phase"], seats = 4, reduced = false): number {
  let at = 0;
  while (ambientFrame(scenario, "en", at, seats, reduced).phase !== phase) at += reduced ? BEAT.slide : 10;
  return at;
}

function draw(frame: AmbientFrame, layout: AmbientLayout = "wide", paused = false) {
  return render(<AmbientStage frame={frame} layout={layout} label="demo" paused={paused} t={t} />);
}

describe("AmbientStage revision", () => {
  it("holds no unseen room in the middle of a line while an insertion is typed", () => {
    const frame = ambientFrame(scenario, "en", firstAt("revising") + BEAT.struck + BEAT.reviseGap + 600, 4);
    const { container } = draw(frame);
    for (const text of container.querySelectorAll(".ambient__text")) {
      for (const unseen of text.querySelectorAll(".ambient__unseen")) {
        // Anything held back sits after the last visible word.
        expect(unseen.nextElementSibling).toBeNull();
      }
    }
  });

  it("on a phone shows no struck words, and the added ones on their own layer (§4.1)", () => {
    const frame = ambientFrame(scenario, "en", firstAt("revising", 3) + BEAT.struck + BEAT.reviseGap + 1500, 3);
    const { container } = draw(frame, "stack");
    expect(container.querySelectorAll(".ambient__seg--del")).toHaveLength(0);
    expect(container.querySelectorAll('.ambient__text[data-plain-adds] .ambient__seg--add').length).toBeGreaterThan(0);
    expect(screen.getByTestId("ambient-card-0").textContent).toContain("Revised");
  });

  it("keeps a kind row with room for notes on every card, even with none yet", () => {
    const { container } = draw(ambientFrame(scenario, "en", 1, 4), "stack");
    expect(container.querySelectorAll(".idea-card")).toHaveLength(4);
    expect(container.querySelectorAll(".idea-card__kind-row .ambient__notes")).toHaveLength(4);
  });
});

describe("AmbientStage seats and paper", () => {
  it("keeps every card with its owner, and a paper token flies instead (B12)", () => {
    const frame = ambientFrame(scenario, "en", 12_000, 4);
    expect(frame.phase).toBe("reading");
    draw(frame);
    for (const seat of [0, 1, 2, 3]) {
      expect(screen.getByTestId(`ambient-seat-${seat}`).contains(screen.getByTestId(`ambient-card-${seat}`))).toBe(true);
      expect(screen.getByTestId(`ambient-token-${seat}`)).toBeTruthy();
    }
  });

  it("says in the reader's chip whose paper it reads", () => {
    draw(ambientFrame(scenario, "en", 12_000, 4));
    // Seat 1 reads seat 0's card: "Reading ← ●".
    const chip = screen.getByTestId("ambient-seat-1").querySelector(".status-chip")!;
    expect(chip.getAttribute("data-status")).toBe("reading");
    expect(chip.textContent).toContain("Reading");
    expect(chip.textContent).toContain("●");
  });

  it("puts the phase and the round at the table's centre, and says when the demo is paused", () => {
    const frame = ambientFrame(scenario, "en", 12_000, 4);
    const { rerender } = draw(frame);
    expect(screen.getByTestId("ambient-caption").textContent).toContain("Reading");
    expect(screen.getByTestId("ambient-caption").textContent).toContain("Round 1 / 2");
    rerender(<AmbientStage frame={frame} layout="wide" label="demo" paused t={t} />);
    expect(screen.getByTestId("ambient-caption").textContent).toContain("Paused");
  });

  it("counts round 2 from the moment the revision is in", () => {
    draw(ambientFrame(scenario, "en", firstAt("converging"), 4));
    expect(screen.getByTestId("ambient-caption").textContent).toContain("Round 2 / 2");
  });

  it("with reduced motion no token flies and every card is fully drawn (B30)", () => {
    const frame = ambientFrame(scenario, "en", firstAt("reading", 4, true) + 10, 4, true);
    const { container } = draw(frame);
    expect(container.querySelectorAll(".paper-token")).toHaveLength(0);
    for (const card of container.querySelectorAll<HTMLElement>(".idea-card")) expect(card.style.opacity).toBe("");
  });
});

describe("AmbientStage docks", () => {
  it("watches every card as well as the scene, so a dock follows a card that changes size alone", () => {
    const observed: Element[] = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe(target: Element) {
          observed.push(target);
        }
        disconnect() {}
        unobserve() {}
      },
    );
    draw(ambientFrame(scenario, "en", 12_000, 4));
    expect(observed.filter((el) => el.classList.contains("ambient__scene"))).toHaveLength(1);
    expect(observed.filter((el) => el.classList.contains("seat-unit"))).toHaveLength(4);
  });
});
