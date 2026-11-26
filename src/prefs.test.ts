import { describe, expect, it } from "vitest";
import { loadPrefs, savePrefs } from "./prefs.ts";
import { memoryStorage } from "./testing/memoryStorage.ts";

describe("prefs", () => {
  it("defaults to the browser language and the dark theme", () => {
    expect(loadPrefs(undefined, "tr-TR")).toEqual({ locale: "tr", theme: "dark" });
    expect(loadPrefs(memoryStorage(), "en-US")).toEqual({ locale: "en", theme: "dark" });
  });

  it("round-trips and ignores junk", () => {
    const storage = memoryStorage();
    savePrefs(storage, { locale: "tr", theme: "light" });
    expect(loadPrefs(storage, "en")).toEqual({ locale: "tr", theme: "light" });
    storage.setItem("agent-council:prefs", '{"locale":"xx","theme":5}');
    expect(loadPrefs(storage, "en")).toEqual({ locale: "en", theme: "dark" });
    storage.setItem("agent-council:prefs", "not json");
    expect(loadPrefs(storage, "tr")).toEqual({ locale: "tr", theme: "dark" });
  });

  it("a storage that throws never breaks saving", () => {
    const broken = { getItem: () => null, setItem: () => { throw new Error("quota"); } };
    expect(() => savePrefs(broken, { locale: "en", theme: "dark" })).not.toThrow();
    expect(() => savePrefs(undefined, { locale: "en", theme: "dark" })).not.toThrow();
  });
});
