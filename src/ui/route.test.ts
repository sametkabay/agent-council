import { describe, expect, it } from "vitest";
import { isSettingsTab, parseHash, SETTINGS_TABS, settingsHash } from "./route.ts";

describe("parseHash", () => {
  it("has no overlay for an empty hash, a slash or something else", () => {
    for (const hash of ["", "#", "#/", "#historyx", "#settingsx", "#/other/path"]) {
      expect(parseHash(hash), hash).toEqual({ settings: null, history: false });
    }
  });

  it("opens the History drawer from #history, with or without a leading slash", () => {
    expect(parseHash("#history")).toEqual({ settings: null, history: true });
    expect(parseHash("#/history")).toEqual({ settings: null, history: true });
  });

  it("opens each settings tab from its deep link", () => {
    for (const tab of SETTINGS_TABS) expect(parseHash(`#settings/${tab}`)).toEqual({ settings: { tab, sub: null }, history: false });
  });

  it("falls back to General for a bare or unknown tab", () => {
    expect(parseHash("#settings")).toEqual({ settings: { tab: "general", sub: null }, history: false });
    expect(parseHash("#settings/")).toEqual({ settings: { tab: "general", sub: null }, history: false });
    expect(parseHash("#settings/nope")).toEqual({ settings: { tab: "general", sub: null }, history: false });
    expect(parseHash("#settings/nope/new")).toEqual({ settings: { tab: "general", sub: null }, history: false });
  });

  it("reads a sub state below a tab, and a leading slash", () => {
    expect(parseHash("#settings/models/new")).toEqual({ settings: { tab: "models", sub: "new" }, history: false });
    expect(parseHash("#/settings/models/a%2Fb")).toEqual({ settings: { tab: "models", sub: "a/b" }, history: false });
  });
});

describe("settingsHash", () => {
  it("writes the hash parseHash reads", () => {
    expect(settingsHash("general")).toBe("#settings/general");
    expect(settingsHash("models", "new")).toBe("#settings/models/new");
    expect(parseHash(settingsHash("models", "a/b c"))).toEqual({ settings: { tab: "models", sub: "a/b c" }, history: false });
  });
});

describe("isSettingsTab", () => {
  it("accepts only the four tabs", () => {
    expect(SETTINGS_TABS).toEqual(["general", "models", "data", "about"]);
    expect(isSettingsTab("about")).toBe(true);
    expect(isSettingsTab("history")).toBe(false);
    expect(isSettingsTab(undefined)).toBe(false);
  });
});
