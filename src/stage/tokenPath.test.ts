import { describe, expect, it } from "vitest";
import { arcPoint, MAX_BULGE, tokenOpacity } from "./tokenPath";

describe("arcPoint", () => {
  const a = { x: 0, y: 0 };
  const b = { x: 400, y: 0 };

  it("starts at the owner and ends at the reader", () => {
    expect(arcPoint(a, b, 0)).toEqual({ x: 0, y: 0 });
    expect(arcPoint(a, b, 1).x).toBeCloseTo(400);
    expect(arcPoint(a, b, 1).y).toBeCloseTo(0);
  });

  it("bulges to one side in the middle, never more than the cap", () => {
    const mid = arcPoint(a, b, 0.5);
    expect(mid.x).toBeCloseTo(200);
    expect(Math.abs(mid.y)).toBeCloseTo(MAX_BULGE);
  });

  it("draws a sideways arc down a phone's list", () => {
    const mid = arcPoint({ x: 100, y: 0 }, { x: 100, y: 300 }, 0.5);
    expect(mid.y).toBeCloseTo(150);
    expect(mid.x).not.toBeCloseTo(100);
  });

  it("stays put when there is nowhere to go", () => {
    expect(arcPoint(a, a, 0.5)).toEqual(a);
  });
});

describe("tokenOpacity", () => {
  it("has no token at home: the card is the paper", () => {
    expect(tokenOpacity(0, 0, 0, 0)).toBe(0);
  });

  it("appears as it leaves, stays with the reader, and fades as it lands home", () => {
    expect(tokenOpacity(0, 0, 1, 0)).toBe(0);
    expect(tokenOpacity(0, 0, 1, 0.5)).toBe(1);
    expect(tokenOpacity(0, 1, 1, 0)).toBe(1);
    expect(tokenOpacity(0, 1, 0, 0.5)).toBe(1);
    expect(tokenOpacity(0, 1, 0, 1)).toBe(0);
  });
});
