// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RunFooter } from "./RunFooter.tsx";
import { formatElapsed, useElapsed } from "./useElapsed.ts";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("formatElapsed", () => {
  it("is minutes and two-digit seconds", () => {
    expect(formatElapsed(0)).toBe("0:00");
    expect(formatElapsed(999)).toBe("0:00");
    expect(formatElapsed(9_000)).toBe("0:09");
    expect(formatElapsed(61_000)).toBe("1:01");
    expect(formatElapsed(600_000)).toBe("10:00");
    expect(formatElapsed(-5)).toBe("0:00");
  });
});

describe("useElapsed", () => {
  function Clock({ running }: { running: boolean }) {
    return <p data-testid="t">{formatElapsed(useElapsed(running))}</p>;
  }

  it("counts while running and keeps the value when it stops", () => {
    vi.useFakeTimers();
    const { rerender } = render(<Clock running />);
    expect(screen.getByTestId("t").textContent).toBe("0:00");
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(screen.getByTestId("t").textContent).toBe("0:03");
    rerender(<Clock running={false} />);
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(screen.getByTestId("t").textContent).toBe("0:03");
  });
});

describe("RunFooter", () => {
  it("shows the status text, the elapsed time and a skip button that only shortens the show", () => {
    const skip = vi.fn();
    render(<RunFooter locale="en" text="Round 1/2 · Answer · 3 calls" elapsedMs={65_000} onSkip={skip} />);
    expect(screen.getByText("Round 1/2 · Answer · 3 calls")).toBeTruthy();
    expect(screen.getByText("1:05")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Skip animation" }));
    expect(skip).toHaveBeenCalledTimes(1);
  });

  it("has no time and no skip button in a replay, and speaks Turkish", () => {
    render(<RunFooter locale="tr" text="Tur 1/2" />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(document.querySelector(".rf-elapsed")).toBeNull();
    cleanup();
    render(<RunFooter locale="tr" text="Tur 1/2" onSkip={() => {}} />);
    expect(screen.getByRole("button", { name: "Animasyonu atla" })).toBeTruthy();
  });
});
