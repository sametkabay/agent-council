// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { installMatchMedia } from "@/testing/domHelpers";
import { ResultPodium } from "./ResultPodium";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const seats = [
  { seat: 0, rank: 1, score: 8.5, winner: true },
  { seat: 1, rank: 2, score: 7, state: "done" as const },
  { seat: 2, rank: 3, score: 6, state: "done" as const },
] as const;
const models = ["evren/gemma-4-31b", "evren/qwen3.8-flash-next", "evren/deepseek-v4.1-flash"];

function podium() {
  return render(<ResultPodium locale="en" seats={seats} models={models} label="Podium" canGo={() => false} onGo={() => {}} />);
}

const modelLines = (container: HTMLElement) => [...container.querySelectorAll<HTMLElement>(".podium__model")].map((node) => node.textContent);

describe("ResultPodium model names (AGE-196)", () => {
  it("on a phone the three long model ids are cut to fit their column, the provider goes first", () => {
    installMatchMedia({ "(max-width: 639px)": true });
    const { container } = podium();
    const lines = modelLines(container);
    expect(lines[0]).toBe("gemma-4-31b");
    for (const line of lines) expect(line!.length).toBeLessThanOrEqual(12);
  });

  it("on a wide screen the name keeps its provider when it fits, and the full id is in the title", () => {
    installMatchMedia({});
    const { container } = podium();
    expect(modelLines(container)[0]).toBe("evren/gemma-4-31b");
    expect(container.querySelector<HTMLElement>(".podium__model")!.title).toBe("evren/gemma-4-31b");
  });
});
