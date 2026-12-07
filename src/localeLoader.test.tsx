// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Fresh module graph per test: the setup file preloads all ten languages, the app does not. */
async function fresh() {
  vi.resetModules();
  const [i18n, loader, script, rtl, prefsHook, prefs] = await Promise.all([
    import("@/i18n"),
    import("@/localeLoader"),
    import("@/demo/ambient/script"),
    import("@testing-library/react"),
    import("@/ui/usePrefs"),
    import("@/prefs"),
  ]);
  return { ...i18n, ...loader, ...script, ...rtl, ...prefsHook, ...prefs };
}

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("loading a language on demand", () => {
  it("starts with English only, and an unloaded language reads as English", async () => {
    const app = await fresh();
    expect(app.isLocaleReady("en")).toBe(true);
    for (const locale of app.LOCALES.filter((value) => value !== "en")) expect(app.isLocaleReady(locale), locale).toBe(false);
    expect(app.translate("tr", "seat", { n: 2 })).toBe("Seat 2");
    expect(app.AMBIENT_CAPTIONS.ja.thinking).toBe("Thinking");
    expect(app.AMBIENT_SEAT_NAMES.ru[0]).toBe("Amber");
  });

  it("loads the dictionary and the demo's words, then reads in that language", async () => {
    const app = await fresh();
    await app.loadLocale("ja");
    expect(app.isLocaleReady("ja")).toBe(true);
    expect(app.isLocaleReady("ru")).toBe(false);
    expect(app.translate("ja", "seat", { n: 2 })).toBe(app.messages.ja.seat.replace("{n}", "2"));
    expect(app.translate("ja", "seat", { n: 2 })).not.toBe("Seat 2");
    expect(app.AMBIENT_CAPTIONS.ja.thinking).not.toBe("Thinking");
    await app.loadLocale("ja");
  });

  it("the picker waits for a language to load, then switches; the rest of a change applies at once", async () => {
    const app = await fresh();
    const { result } = app.renderHook(() => app.usePrefs());
    expect(result.current.prefs.locale).toBe("en");
    app.act(() => result.current.update({ locale: "de", theme: "dark" }));
    expect(result.current.prefs.theme).toBe("dark");
    expect(result.current.prefs.locale).toBe("en");
    await app.waitFor(() => expect(result.current.prefs.locale).toBe("de"));
    expect(document.documentElement.lang).toBe("de");
    expect(JSON.parse(localStorage.getItem(app.PREFS_KEY) ?? "null").locale).toBe("de");
    // Already loaded: no wait.
    app.act(() => result.current.update({ locale: "en" }));
    expect(result.current.prefs.locale).toBe("en");
    app.cleanup();
  });

  it("the last language asked for wins when two loads overlap", async () => {
    const app = await fresh();
    const { result } = app.renderHook(() => app.usePrefs());
    app.act(() => {
      result.current.update({ locale: "ko" });
      result.current.update({ locale: "fr" });
    });
    await app.waitFor(() => expect(result.current.prefs.locale).toBe("fr"));
    await app.loadLocale("ko");
    expect(result.current.prefs.locale).toBe("fr");
    app.cleanup();
  });
});
