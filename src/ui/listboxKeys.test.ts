import { describe, expect, it } from "vitest";
import { initialActive, isTypeaheadKey, moveActive, TYPEAHEAD_RESET_MS, typeahead } from "./listboxKeys.ts";

const options = [
  { label: "Apple" },
  { label: "Avocado", disabled: true },
  { label: "Banana" },
  { label: "Blueberry" },
  { label: "Cherry" },
];

describe("moveActive", () => {
  it("steps down and up and skips disabled rows", () => {
    expect(moveActive("ArrowDown", 0, options)).toBe(2);
    expect(moveActive("ArrowUp", 2, options)).toBe(0);
    expect(moveActive("ArrowDown", 2, options)).toBe(3);
  });

  it("stays at the ends instead of wrapping", () => {
    expect(moveActive("ArrowDown", 4, options)).toBe(4);
    expect(moveActive("ArrowUp", 0, options)).toBe(0);
  });

  it("jumps to the first and last enabled row", () => {
    expect(moveActive("Home", 3, options)).toBe(0);
    expect(moveActive("End", 0, options)).toBe(4);
    expect(moveActive("Home", 3, [{ label: "x", disabled: true }, { label: "y" }])).toBe(1);
  });

  it("keeps the row for other keys and for a list with nothing enabled", () => {
    expect(moveActive("Enter", 2, options)).toBe(2);
    expect(moveActive("ArrowDown", 0, [{ label: "x", disabled: true }])).toBe(0);
  });
});

describe("typeahead", () => {
  const start = { buffer: "", at: 0 };

  it("jumps to the next row starting with the letter, after the current one", () => {
    expect(typeahead(start, "b", 1000, 0, options).index).toBe(2);
    expect(typeahead(start, "b", 1000, 2, options).index).toBe(3);
    expect(typeahead(start, "b", 1000, 3, options).index).toBe(2);
  });

  it("builds a prefix from letters typed in quick succession", () => {
    const first = typeahead(start, "b", 1000, 0, options);
    const second = typeahead(first.state, "l", 1200, first.index, options);
    expect(second.state.buffer).toBe("bl");
    expect(second.index).toBe(3);
  });

  it("starts over after the pause", () => {
    const first = typeahead(start, "c", 1000, 0, options);
    const later = typeahead(first.state, "a", 1000 + TYPEAHEAD_RESET_MS + 1, first.index, options);
    expect(later.state.buffer).toBe("a");
    expect(later.index).toBe(0);
  });

  it("the same letter again cycles through its rows", () => {
    const first = typeahead(start, "b", 1000, 0, options);
    const second = typeahead(first.state, "b", 1100, first.index, options);
    expect(first.index).toBe(2);
    expect(second.index).toBe(3);
    const third = typeahead(second.state, "b", 1200, second.index, options);
    expect(third.index).toBe(2);
  });

  it("never lands on a disabled row and keeps the row when nothing matches", () => {
    expect(typeahead(start, "a", 1000, 0, options).index).toBe(0);
    expect(typeahead(start, "z", 1000, 3, options).index).toBe(3);
    expect(typeahead(start, "z", 1000, 3, []).index).toBe(3);
  });

  it("is case-insensitive", () => {
    expect(typeahead(start, "C", 1000, 0, options).index).toBe(4);
  });
});

describe("isTypeaheadKey", () => {
  it("accepts a plain character and rejects space, named keys and shortcuts", () => {
    expect(isTypeaheadKey({ key: "a" })).toBe(true);
    expect(isTypeaheadKey({ key: " " })).toBe(false);
    expect(isTypeaheadKey({ key: "Enter" })).toBe(false);
    expect(isTypeaheadKey({ key: "a", ctrlKey: true })).toBe(false);
    expect(isTypeaheadKey({ key: "a", metaKey: true })).toBe(false);
    expect(isTypeaheadKey({ key: "a", altKey: true })).toBe(false);
  });
});

describe("initialActive", () => {
  it("opens on the selected row, else the first enabled one", () => {
    expect(initialActive(options, 3)).toBe(3);
    expect(initialActive(options, -1)).toBe(0);
    expect(initialActive(options, 1)).toBe(0);
    expect(initialActive([{ label: "x", disabled: true }], -1)).toBe(-1);
  });
});
