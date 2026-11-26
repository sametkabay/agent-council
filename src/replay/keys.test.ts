import { describe, expect, it } from "vitest";
import { actionForKey, type KeyInfo, type TargetInfo } from "./keys";

const key = (name: string, extra: Partial<KeyInfo> = {}): KeyInfo => ({ key: name, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, ...extra });
const on = (tag: string, role: string | null = null, editable = false): TargetInfo => ({ tag, role, editable });
const shell = on("section");

describe("replay shortcuts", () => {
  it("maps the keys when focus is on the shell or on a toolbar button", () => {
    expect(actionForKey(key("ArrowRight"), shell)).toBe("forward");
    expect(actionForKey(key("ArrowLeft"), shell)).toBe("back");
    expect(actionForKey(key(" "), shell)).toBe("toggle");
    expect(actionForKey(key("Home"), shell)).toBe("start");
    expect(actionForKey(key("End"), shell)).toBe("end");
    expect(actionForKey(key("ArrowRight", { shiftKey: true }), shell)).toBe("nextPhase");
    expect(actionForKey(key("ArrowLeft", { shiftKey: true }), shell)).toBe("prevPhase");
    expect(actionForKey(key("ArrowRight"), on("button"))).toBe("forward");
  });

  it("leaves fields alone", () => {
    for (const tag of ["input", "textarea", "select"]) {
      expect(actionForKey(key("ArrowRight"), on(tag))).toBeNull();
      expect(actionForKey(key(" "), on(tag))).toBeNull();
      expect(actionForKey(key("Home"), on(tag))).toBeNull();
    }
    expect(actionForKey(key("ArrowLeft"), on("div", null, true))).toBeNull();
  });

  it("leaves tabs, trees, listboxes and radio groups their own keys", () => {
    expect(actionForKey(key("ArrowRight"), on("button", "tab"))).toBeNull();
    expect(actionForKey(key("Home"), on("button", "tab"))).toBeNull();
    expect(actionForKey(key("ArrowRight"), on("li", "treeitem"))).toBeNull();
    expect(actionForKey(key("ArrowRight"), on("button", "radio"))).toBeNull();
    expect(actionForKey(key("Home"), on("li", "option"))).toBeNull();
    expect(actionForKey(key("End"), on("div", "row"))).toBeNull();
    // ←/→ are free in a listbox, which only uses ↑/↓.
    expect(actionForKey(key("ArrowRight"), on("li", "option"))).toBe("forward");
  });

  it("does not steal Space from buttons, switches and disclosure summaries", () => {
    expect(actionForKey(key(" "), on("button"))).toBeNull();
    expect(actionForKey(key(" "), on("button", "switch"))).toBeNull();
    expect(actionForKey(key(" "), on("summary"))).toBeNull();
    expect(actionForKey(key(" "), on("div", "row"))).toBeNull();
    expect(actionForKey(key("ArrowRight"), on("button", "switch"))).toBe("forward");
  });

  it("Alt+arrows work from anywhere, fields and tabs included", () => {
    expect(actionForKey(key("ArrowRight", { altKey: true }), on("input"))).toBe("forward");
    expect(actionForKey(key("ArrowLeft", { altKey: true }), on("button", "tab"))).toBe("back");
    expect(actionForKey(key("ArrowLeft", { altKey: true, shiftKey: true }), shell)).toBeNull();
    expect(actionForKey(key("Home", { altKey: true }), shell)).toBeNull();
  });

  it("ignores browser and system chords and other keys", () => {
    expect(actionForKey(key("ArrowLeft", { ctrlKey: true }), shell)).toBeNull();
    expect(actionForKey(key("ArrowLeft", { metaKey: true }), shell)).toBeNull();
    expect(actionForKey(key("a"), shell)).toBeNull();
    expect(actionForKey(key("Home", { shiftKey: true }), shell)).toBeNull();
  });
});
