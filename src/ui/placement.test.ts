import { describe, expect, it } from "vitest";
import { placePanel } from "./placement.ts";

const viewport = { width: 1000, height: 800 };
const anchor = { top: 100, left: 200, right: 300, bottom: 140 };

describe("placePanel", () => {
  it("opens below the anchor, aligned to its start", () => {
    expect(placePanel(anchor, { width: 240, height: 200 }, viewport, "bottom-start")).toEqual({
      top: 146,
      left: 200,
      side: "bottom",
      maxHeight: 646,
    });
  });

  it("aligns to the end of the anchor", () => {
    expect(placePanel(anchor, { width: 240, height: 100 }, viewport, "bottom-end").left).toBe(60);
  });

  it("stays inside the viewport on both sides", () => {
    expect(placePanel({ ...anchor, left: 940, right: 990 }, { width: 240, height: 100 }, viewport, "bottom-start").left).toBe(752);
    expect(placePanel({ ...anchor, left: 0, right: 20 }, { width: 240, height: 100 }, viewport, "bottom-end").left).toBe(8);
  });

  it("flips above when it does not fit below and there is more room above", () => {
    const low = { top: 700, left: 200, right: 300, bottom: 740 };
    expect(placePanel(low, { width: 240, height: 300 }, viewport, "bottom-start")).toEqual({
      top: 394,
      left: 200,
      side: "top",
      maxHeight: 686,
    });
  });

  it("stays below when neither side fits but below is larger, and caps the height", () => {
    const placed = placePanel(anchor, { width: 240, height: 5000 }, viewport, "bottom-start");
    expect(placed.side).toBe("bottom");
    expect(placed.maxHeight).toBe(646);
  });

  it("caps a tall panel to the room above when that side wins", () => {
    const low = { top: 700, left: 200, right: 300, bottom: 740 };
    const placed = placePanel(low, { width: 240, height: 5000 }, viewport, "bottom-start");
    expect(placed.side).toBe("top");
    expect(placed.top).toBe(700 - 6 - 686);
  });
});
