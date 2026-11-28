// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FLASH_MS, useFlash } from "./useFlash";

/** A button that flashes on click and shows whether the flag is on. */
function Probe({ ms }: { ms?: number }) {
  const [active, flash] = useFlash(ms);
  return (
    <button type="button" onClick={flash}>
      {active ? "on" : "off"}
    </button>
  );
}

const press = () => fireEvent.click(screen.getByRole("button"));
const state = () => screen.getByRole("button").textContent;

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("useFlash", () => {
  it("is on at once after flash() and off after 1.2 s", () => {
    expect(FLASH_MS).toBe(1200);
    render(<Probe />);
    expect(state()).toBe("off");
    press();
    expect(state()).toBe("on");
    act(() => vi.advanceTimersByTime(1199));
    expect(state()).toBe("on");
    act(() => vi.advanceTimersByTime(1));
    expect(state()).toBe("off");
  });

  it("restarts the clock when flash() is called again", () => {
    render(<Probe />);
    press();
    act(() => vi.advanceTimersByTime(1000));
    press();
    act(() => vi.advanceTimersByTime(1000));
    expect(state()).toBe("on");
    act(() => vi.advanceTimersByTime(200));
    expect(state()).toBe("off");
  });

  it("takes its duration from the argument", () => {
    render(<Probe ms={300} />);
    press();
    act(() => vi.advanceTimersByTime(300));
    expect(state()).toBe("off");
  });

  it("clears its timer on unmount, so nothing fires into a gone component", () => {
    const { unmount } = render(<Probe />);
    press();
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
