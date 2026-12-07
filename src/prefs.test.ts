import { describe, expect, it } from "vitest";
import { LOCALES, type Locale } from "./i18n/index.ts";
import { applyPrefs, loadPrefs, PREFS_KEY, resolveTheme, savePrefs, type Prefs, type PrefsRoot } from "./prefs.ts";
import { memoryStorage } from "./testing/memoryStorage.ts";

const defaults = (locale: Locale = "en"): Prefs => ({ locale, theme: "system", motion: "system", shortcuts: true, inspectorOpen: false });

describe("prefs", () => {
  it("defaults to English, the system theme, system motion and shortcuts on", () => {
    expect(loadPrefs(undefined)).toEqual(defaults("en"));
    expect(loadPrefs(memoryStorage())).toEqual(defaults("en"));
  });

  it("never reads the browser language: a Turkish browser still starts in English", () => {
    const original = Object.getOwnPropertyDescriptor(globalThis.navigator, "language");
    Object.defineProperty(globalThis.navigator, "language", { value: "tr-TR", configurable: true });
    try {
      expect(loadPrefs(memoryStorage()).locale).toBe("en");
    } finally {
      if (original) Object.defineProperty(globalThis.navigator, "language", original);
      else delete (globalThis.navigator as { language?: string }).language;
    }
  });

  it("keeps a saved language of any of the ten and falls back to English for anything else", () => {
    const storage = memoryStorage();
    for (const locale of LOCALES) {
      storage.setItem(PREFS_KEY, JSON.stringify({ locale, theme: "dark" }));
      expect(loadPrefs(storage).locale).toBe(locale);
    }
    for (const bad of ["xx", "EN", "en-US", "tr-TR", "", 7, null, ["tr"]]) {
      storage.setItem(PREFS_KEY, JSON.stringify({ locale: bad, theme: "dark" }));
      expect(loadPrefs(storage), String(bad)).toEqual({ ...defaults("en"), theme: "dark" });
    }
    storage.setItem(PREFS_KEY, JSON.stringify({ theme: "dark" }));
    expect(loadPrefs(storage).locale).toBe("en");
  });

  it("round-trips every field and ignores junk", () => {
    const storage = memoryStorage();
    const saved: Prefs = { locale: "tr", theme: "light", motion: "reduce", shortcuts: false, inspectorOpen: true };
    savePrefs(storage, saved);
    expect(loadPrefs(storage)).toEqual(saved);
    storage.setItem(PREFS_KEY, '{"locale":"xx","theme":5,"motion":"fast","shortcuts":"yes","inspectorOpen":"open"}');
    expect(loadPrefs(storage)).toEqual(defaults("en"));
    storage.setItem(PREFS_KEY, "not json");
    expect(loadPrefs(storage)).toEqual(defaults("en"));
    storage.setItem(PREFS_KEY, "null");
    expect(loadPrefs(storage)).toEqual(defaults("en"));
  });

  it("reads each theme value, including system", () => {
    const storage = memoryStorage();
    for (const theme of ["light", "dark", "system"] as const) {
      storage.setItem(PREFS_KEY, JSON.stringify({ locale: "en", theme }));
      expect(loadPrefs(storage).theme).toBe(theme);
    }
  });

  it("reads a record from before motion and shortcuts existed and keeps its choices", () => {
    const storage = memoryStorage();
    storage.setItem(PREFS_KEY, '{"locale":"tr","theme":"light"}');
    expect(loadPrefs(storage)).toEqual({ locale: "tr", theme: "light", motion: "system", shortcuts: true, inspectorOpen: false });
    storage.setItem(PREFS_KEY, '{"locale":"en","theme":"dark"}');
    expect(loadPrefs(storage)).toEqual({ locale: "en", theme: "dark", motion: "system", shortcuts: true, inspectorOpen: false });
  });

  it("keeps a valid field when another one is junk", () => {
    const storage = memoryStorage();
    storage.setItem(PREFS_KEY, '{"locale":"tr","theme":"nope","motion":"reduce","shortcuts":false}');
    expect(loadPrefs(storage)).toEqual({ locale: "tr", theme: "system", motion: "reduce", shortcuts: false, inspectorOpen: false });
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
