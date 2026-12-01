// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SLOW_SEAT_MS } from "@/ui/motion";
import type { SlowWait } from "./stage";
import { useSlowWait } from "./useSlowWait";

const wait = (since: number): SlowWait => ({ seat: 2, since, epoch: "1:answer" });

describe("useSlowWait", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(100_000);
  });
  afterEach(() => vi.useRealTimers());

  it("is null while no seat is alone, and in a replay", () => {
    expect(renderHook(() => useSlowWait(null, true)).result.current).toBeNull();
    expect(renderHook(() => useSlowWait(wait(100_000), false)).result.current).toBeNull();
  });

  it("counts from the moment the others finished, and moves once a second", () => {
    const since = 100_000;
    const { result } = renderHook(() => useSlowWait(wait(since), true));
    act(() => vi.advanceTimersByTime(SLOW_SEAT_MS + 1_000));
    expect(result.current).toBeGreaterThanOrEqual(SLOW_SEAT_MS);
    expect(result.current).toBeLessThan(SLOW_SEAT_MS + 2_000);
  });

  it("does not show a count before SLOW_SEAT_MS: the caller checks the threshold", () => {
    const { result } = renderHook(() => useSlowWait(wait(100_000), true));
    act(() => vi.advanceTimersByTime(5_000));
    expect(result.current).toBeLessThan(SLOW_SEAT_MS);
  });
});
