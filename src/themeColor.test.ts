import { describe, expect, it } from "vitest";
import { applyThemeColorMeta, THEME_COLORS } from "./themeColor.ts";

describe("theme-color meta", () => {
  it("writes the light and dark chrome colours", () => {
    const meta = { content: "", setAttribute(_name: string, value: string) {
      this.content = value;
    } };
    const doc = {
      querySelector: (sel: string) => (sel === 'meta[name="theme-color"]' ? meta : null),
    };
    applyThemeColorMeta(doc, "dark");
    expect(meta.content).toBe(THEME_COLORS.dark);
    applyThemeColorMeta(doc, "light");
    expect(meta.content).toBe(THEME_COLORS.light);
  });

  it("survives a document without querySelector", () => {
    expect(() => applyThemeColorMeta({}, "dark")).not.toThrow();
    expect(() => applyThemeColorMeta(null, "light")).not.toThrow();
  });
});
