import { describe, expect, it } from "vitest";
import { centerScrollTop, scrollTopFor, virtualWindow } from "./virtual";

describe("virtual window", () => {
  it("draws only the visible rows plus the overscan", () => {
    const win = virtualWindow({ scrollTop: 4000, viewport: 400, rowHeight: 40, count: 10_000 });
    expect(win.start).toBe(100 - 8);
    expect(win.end).toBe(100 + 11 + 8);
    expect(win.offsetTop).toBe(win.start * 40);
    expect(win.totalHeight).toBe(400_000);
    expect(win.end - win.start).toBeLessThanOrEqual(40);
  });

  it("clamps at both ends and handles an empty list", () => {
    expect(virtualWindow({ scrollTop: 0, viewport: 400, rowHeight: 40, count: 5 })).toEqual({ start: 0, end: 5, offsetTop: 0, totalHeight: 200 });
    expect(virtualWindow({ scrollTop: 10_000_000, viewport: 400, rowHeight: 40, count: 50 }).end).toBe(50);
    expect(virtualWindow({ scrollTop: 0, viewport: 400, rowHeight: 40, count: 0 })).toEqual({ start: 0, end: 0, offsetTop: 0, totalHeight: 0 });
    expect(virtualWindow({ scrollTop: -50, viewport: 400, rowHeight: 40, count: 50 }).start).toBe(0);
  });

  it("scrolls the least that brings a row into view", () => {
    expect(scrollTopFor(2, 40, 400, 0)).toBe(0);
    expect(scrollTopFor(20, 40, 400, 0)).toBe(440);
    expect(scrollTopFor(1, 40, 400, 400)).toBe(40);
  });

  it("centres a row and stays inside the list", () => {
    expect(centerScrollTop(50, 40, 400, 100)).toBe(50 * 40 - 180);
    expect(centerScrollTop(0, 40, 400, 100)).toBe(0);
    expect(centerScrollTop(99, 40, 400, 100)).toBe(100 * 40 - 400);
  });
});
