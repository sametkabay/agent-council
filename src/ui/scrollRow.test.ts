// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { scrollRowIntoView } from "./scrollRow.ts";

function box(top: number, height: number): HTMLElement {
  const element = document.createElement("div");
  element.getBoundingClientRect = () => ({ top, bottom: top + height, height, left: 0, right: 0, width: 0, x: 0, y: top, toJSON: () => ({}) });
  return element;
}

describe("scrollRowIntoView", () => {
  it("scrolls the container down to a row below it, and up to a row above it", () => {
    const container = box(100, 100);
    container.scrollTop = 50;
    scrollRowIntoView(box(180, 40), container); // bottom 220, 20 past the edge
    expect(container.scrollTop).toBe(70);
    scrollRowIntoView(box(60, 40), container); // top 60, 40 before the edge
    expect(container.scrollTop).toBe(30);
  });

  it("leaves a row that is in view, and a missing row or container, alone", () => {
    const container = box(100, 100);
    container.scrollTop = 10;
    scrollRowIntoView(box(120, 40), container);
    scrollRowIntoView(null, container);
    scrollRowIntoView(box(0, 10), null);
    expect(container.scrollTop).toBe(10);
  });
});
