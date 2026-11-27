// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IconButton } from "./Button.tsx";
import { Tooltip } from "./Tooltip.tsx";

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Tooltip", () => {
  it("shows after 300 ms of hover and hides on leave", () => {
    render(
      <Tooltip label="Hint">
        <button>Target</button>
      </Tooltip>,
    );
    const wrap = screen.getByRole("button", { name: "Target" }).parentElement as HTMLElement;
    fireEvent.mouseEnter(wrap);
    act(() => vi.advanceTimersByTime(299));
    expect(screen.queryByRole("tooltip")).toBeNull();
    act(() => vi.advanceTimersByTime(2));
    expect(screen.getByRole("tooltip").textContent).toBe("Hint");
    fireEvent.mouseLeave(wrap);
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("leaving before the delay never shows it", () => {
    render(
      <Tooltip label="Hint">
        <button>Target</button>
      </Tooltip>,
    );
    const wrap = screen.getByRole("button").parentElement as HTMLElement;
    fireEvent.mouseEnter(wrap);
    act(() => vi.advanceTimersByTime(100));
    fireEvent.mouseLeave(wrap);
    act(() => vi.advanceTimersByTime(1000));
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("describes the child while open and Esc dismisses only the hint", () => {
    render(
      <Tooltip label="Hint">
        <button>Target</button>
      </Tooltip>,
    );
    const button = screen.getByRole("button", { name: "Target" });
    const wrap = button.parentElement as HTMLElement;
    fireEvent.mouseEnter(wrap);
    act(() => vi.advanceTimersByTime(400));
    expect(button.getAttribute("aria-describedby")).toBe(screen.getByRole("tooltip").id);
    const outer = vi.fn();
    document.addEventListener("keydown", outer);
    fireEvent.keyDown(button, { key: "Escape" });
    expect(screen.queryByRole("tooltip")).toBeNull();
    expect(outer).not.toHaveBeenCalled();
    // Closed already: the next Esc is not swallowed.
    fireEvent.keyDown(button, { key: "Escape" });
    expect(outer).toHaveBeenCalledTimes(1);
    document.removeEventListener("keydown", outer);
  });

  it("opens on keyboard focus but not on a mouse-made focus", () => {
    render(
      <Tooltip label="Hint">
        <button>Target</button>
      </Tooltip>,
    );
    const button = screen.getByRole("button", { name: "Target" });
    const matches = vi.spyOn(button, "matches");
    matches.mockReturnValue(false);
    fireEvent.focus(button);
    act(() => vi.advanceTimersByTime(400));
    expect(screen.queryByRole("tooltip")).toBeNull();
    matches.mockReturnValue(true);
    fireEvent.focus(button);
    act(() => vi.advanceTimersByTime(400));
    expect(screen.getByRole("tooltip")).toBeTruthy();
    fireEvent.blur(button);
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("does not describe the child when told not to (icon buttons)", () => {
    render(<IconButton label="Settings" icon={<span>i</span>} />);
    const button = screen.getByRole("button", { name: "Settings" });
    fireEvent.mouseEnter(button.parentElement as HTMLElement);
    act(() => vi.advanceTimersByTime(400));
    expect(screen.getByRole("tooltip").textContent).toBe("Settings");
    expect(button.hasAttribute("aria-describedby")).toBe(false);
  });

  it("aligns to the end when asked", () => {
    render(
      <Tooltip label="Hint" align="end">
        <button>Target</button>
      </Tooltip>,
    );
    fireEvent.mouseEnter(screen.getByRole("button").parentElement as HTMLElement);
    act(() => vi.advanceTimersByTime(400));
    expect(screen.getByRole("tooltip").className).toContain("tooltip--end");
  });
});
