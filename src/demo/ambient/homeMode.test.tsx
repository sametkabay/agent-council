// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AMBIENT_EXIT_MS, resolveHomeMode, useAmbientExit, type HomeMode } from "./homeMode.ts";

describe("resolveHomeMode", () => {
  it("draws nothing until the library has been read", () => {
    expect(resolveHomeMode({ libraryReady: false, modelCount: 0, watching: false })).toBe("loading");
    // A returning user with models never sees the demo flash while the store opens.
    expect(resolveHomeMode({ libraryReady: false, modelCount: 3, watching: true })).toBe("loading");
  });

  it("no model: the endless demo, whatever the user asked for", () => {
    expect(resolveHomeMode({ libraryReady: true, modelCount: 0, watching: false })).toBe("ambient");
    expect(resolveHomeMode({ libraryReady: true, modelCount: 0, watching: true })).toBe("ambient");
  });

  it("with a model: the ready screen, or one pass of the demo when it was asked for", () => {
    expect(resolveHomeMode({ libraryReady: true, modelCount: 1, watching: false })).toBe("ready");
    expect(resolveHomeMode({ libraryReady: true, modelCount: 5, watching: true })).toBe("ambient-once");
  });
});

describe("useAmbientExit", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const exit = (initial: HomeMode) => renderHook(({ mode }) => useAmbientExit(mode), { initialProps: { mode: initial } });

  it("holds `leaving` for the length of the fade after the first model, in the very render that changes the mode", () => {
    const hook = exit("ambient");
    expect(hook.result.current.leaving).toBe(false);
    hook.rerender({ mode: "ready" });
    expect(hook.result.current.leaving).toBe(true);
    act(() => vi.advanceTimersByTime(AMBIENT_EXIT_MS - 1));
    expect(hook.result.current.leaving).toBe(true);
    act(() => vi.advanceTimersByTime(1));
    expect(hook.result.current.leaving).toBe(false);
  });

  it("a load straight into the ready screen plays no entrance", () => {
    const hook = exit("loading");
    hook.rerender({ mode: "ready" });
    expect(hook.result.current.leaving).toBe(false);
  });

  it("the end of a watched demo, or deleting the last model, is not a first model", () => {
    const watched = exit("ambient-once");
    watched.rerender({ mode: "ready" });
    expect(watched.result.current.leaving).toBe(false);

    const deleted = exit("ready");
    deleted.rerender({ mode: "ambient" });
    expect(deleted.result.current.leaving).toBe(false);
  });

  it("goes back to ambient at once if the model is removed during the fade", () => {
    const hook = exit("ambient");
    hook.rerender({ mode: "ready" });
    expect(hook.result.current.leaving).toBe(true);
    hook.rerender({ mode: "ambient" });
    expect(hook.result.current.leaving).toBe(false);
  });
});
