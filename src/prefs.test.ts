import { describe, expect, it } from "vitest";
import { applyPrefs, loadPrefs, PREFS_KEY, resolveTheme, savePrefs, type Prefs, type PrefsRoot } from "./prefs.ts";
import { memoryStorage } from "./testing/memoryStorage.ts";

const defaults = (locale: "en" | "tr"): Prefs => ({ locale, theme: "system", motion: "system", shortcuts: true, inspectorOpen: false });

describe("prefs", () => {
  it("defaults to the browser language, the system theme, system motion and shortcuts on", () => {
    expect(loadPrefs(undefined, "tr-TR")).toEqual(defaults("tr"));
    expect(loadPrefs(memoryStorage(), "en-US")).toEqual(defaults("en"));
  });

  it("round-trips every field and ignores junk", () => {
    const storage = memoryStorage();
    const saved: Prefs = { locale: "tr", theme: "light", motion: "reduce", shortcuts: false, inspectorOpen: true };
    savePrefs(storage, saved);
    expect(loadPrefs(storage, "en")).toEqual(saved);
    storage.setItem(PREFS_KEY, '{"locale":"xx","theme":5,"motion":"fast","shortcuts":"yes","inspectorOpen":"open"}');
    expect(loadPrefs(storage, "en")).toEqual(defaults("en"));
    storage.setItem(PREFS_KEY, "not json");
    expect(loadPrefs(storage, "tr")).toEqual(defaults("tr"));
    storage.setItem(PREFS_KEY, "null");
    expect(loadPrefs(storage, "tr")).toEqual(defaults("tr"));
  });

  it("reads each theme value, including system", () => {
    const storage = memoryStorage();
    for (const theme of ["light", "dark", "system"] as const) {
      storage.setItem(PREFS_KEY, JSON.stringify({ locale: "en", theme }));
      expect(loadPrefs(storage, "en").theme).toBe(theme);
    }
  });

  it("reads a record from before motion and shortcuts existed and keeps its choices", () => {
    const storage = memoryStorage();
    storage.setItem(PREFS_KEY, '{"locale":"tr","theme":"light"}');
    expect(loadPrefs(storage, "en")).toEqual({ locale: "tr", theme: "light", motion: "system", shortcuts: true, inspectorOpen: false });
    storage.setItem(PREFS_KEY, '{"locale":"en","theme":"dark"}');
    expect(loadPrefs(storage, "tr")).toEqual({ locale: "en", theme: "dark", motion: "system", shortcuts: true, inspectorOpen: false });
  });

  it("keeps a valid field when another one is junk", () => {
    const storage = memoryStorage();
    storage.setItem(PREFS_KEY, '{"locale":"tr","theme":"nope","motion":"reduce","shortcuts":false}');
    expect(loadPrefs(storage, "en")).toEqual({ locale: "tr", theme: "system", motion: "reduce", shortcuts: false, inspectorOpen: false });
  });

  it("a storage that throws never breaks saving", () => {
    const broken = { getItem: () => null, setItem: () => { throw new Error("quota"); } };
    expect(() => savePrefs(broken, defaults("en"))).not.toThrow();
    expect(() => savePrefs(undefined, defaults("en"))).not.toThrow();
  });
});

describe("resolveTheme", () => {
  it("system follows the OS and the two fixed themes ignore it", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
  });
});

describe("applyPrefs", () => {
  const root = (): PrefsRoot => ({ lang: "en", dataset: {} });

  it("writes the resolved theme, the pick, the motion pref and the language", () => {
    const el = root();
    const resolved = applyPrefs(el, { locale: "tr", theme: "system", motion: "reduce", shortcuts: true, inspectorOpen: false }, true);
    expect(resolved).toBe("dark");
    expect(el.dataset).toEqual({ theme: "dark", themePref: "system", motion: "reduce" });
    expect(el.lang).toBe("tr");
  });

  it("flips the resolved theme when the OS changes, without touching the pick", () => {
    const el = root();
    const prefs = defaults("en");
    applyPrefs(el, prefs, false);
    expect(el.dataset.theme).toBe("light");
    applyPrefs(el, prefs, true);
    expect(el.dataset.theme).toBe("dark");
    expect(el.dataset.themePref).toBe("system");
  });

  it("a fixed theme never follows the OS", () => {
    const el = root();
    applyPrefs(el, { ...defaults("en"), theme: "light" }, true);
    expect(el.dataset.theme).toBe("light");
    expect(el.dataset.themePref).toBe("light");
  });
});
