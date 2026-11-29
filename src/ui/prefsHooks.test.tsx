// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DARK_QUERY, PREFS_KEY } from "@/prefs";
import { installMatchMedia } from "@/testing/domHelpers";
import { isReducedMotion, pickedReducedMotion, useReducedMotion } from "./reducedMotion.ts";
import { useMediaQuery } from "./useMediaQuery.ts";
import { usePrefs } from "./usePrefs.ts";
import { isSettingsShortcut, useSettingsShortcut } from "./useSettingsShortcut.ts";

const root = document.documentElement;

beforeEach(() => {
  localStorage.clear();
  for (const attribute of ["data-theme", "data-theme-pref", "data-motion"]) root.removeAttribute(attribute);
  root.lang = "";
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("useMediaQuery", () => {
  it("follows the query live", () => {
    const media = installMatchMedia({ "(min-width: 1024px)": false });
    const { result } = renderHook(() => useMediaQuery("(min-width: 1024px)"));
    expect(result.current).toBe(false);
    act(() => media.set("(min-width: 1024px)", true));
    expect(result.current).toBe(true);
  });

  it("is false where matchMedia does not exist", () => {
    vi.stubGlobal("matchMedia", undefined);
    const { result } = renderHook(() => useMediaQuery("(min-width: 1px)"));
    expect(result.current).toBe(false);
  });
});

describe("usePrefs", () => {
  it("starts from the system theme and writes the resolved one on <html>", () => {
    installMatchMedia({ [DARK_QUERY]: true });
    const { result } = renderHook(() => usePrefs());
    expect(result.current.prefs.theme).toBe("system");
    expect(result.current.theme).toBe("dark");
    expect(root.dataset.theme).toBe("dark");
    expect(root.dataset.themePref).toBe("system");
    expect(root.dataset.motion).toBe("system");
  });

  it("with the system theme it follows the OS live, with no reload", () => {
    const media = installMatchMedia({ [DARK_QUERY]: false });
    const { result } = renderHook(() => usePrefs());
    expect(root.dataset.theme).toBe("light");
    act(() => media.set(DARK_QUERY, true));
    expect(result.current.theme).toBe("dark");
    expect(root.dataset.theme).toBe("dark");
    act(() => media.set(DARK_QUERY, false));
    expect(root.dataset.theme).toBe("light");
  });

  it("a fixed theme ignores the OS, and a change applies at once and is saved", () => {
    const media = installMatchMedia({ [DARK_QUERY]: false });
    const { result } = renderHook(() => usePrefs());
    act(() => result.current.update({ theme: "dark" }));
    expect(root.dataset.theme).toBe("dark");
    expect(root.dataset.themePref).toBe("dark");
    act(() => media.set(DARK_QUERY, true));
    act(() => media.set(DARK_QUERY, false));
    expect(root.dataset.theme).toBe("dark");
    expect(JSON.parse(localStorage.getItem(PREFS_KEY) ?? "null")).toMatchObject({ theme: "dark" });
  });

  it("language, motion and shortcuts apply and persist; a new mount reads them back", () => {
    installMatchMedia();
    const first = renderHook(() => usePrefs());
    act(() => first.result.current.update({ locale: "tr", motion: "reduce", shortcuts: false }));
    expect(root.lang).toBe("tr");
    expect(root.dataset.motion).toBe("reduce");
    first.unmount();
    const second = renderHook(() => usePrefs());
    expect(second.result.current.prefs).toEqual({ locale: "tr", theme: "system", motion: "reduce", shortcuts: false, inspectorOpen: false });
  });
});

describe("reduced motion", () => {
  it("is on when the OS asks, or when the user picked Reduce", () => {
    const media = installMatchMedia({ "(prefers-reduced-motion: reduce)": false });
    expect(isReducedMotion()).toBe(false);
    media.set("(prefers-reduced-motion: reduce)", true);
    expect(isReducedMotion()).toBe(true);
    media.set("(prefers-reduced-motion: reduce)", false);
    root.dataset.motion = "reduce";
    expect(pickedReducedMotion()).toBe(true);
    expect(isReducedMotion()).toBe(true);
    root.dataset.motion = "system";
    expect(isReducedMotion()).toBe(false);
  });

  it("the hook reacts to the OS and to the in-app pick", async () => {
    const media = installMatchMedia({ "(prefers-reduced-motion: reduce)": false });
    const { result } = renderHook(() => useReducedMotion());
    expect(result.current).toBe(false);
    act(() => media.set("(prefers-reduced-motion: reduce)", true));
    expect(result.current).toBe(true);
    act(() => media.set("(prefers-reduced-motion: reduce)", false));
    expect(result.current).toBe(false);
    await act(async () => {
      root.dataset.motion = "reduce";
      await Promise.resolve();
    });
    expect(result.current).toBe(true);
  });

  it("works without matchMedia", () => {
    vi.stubGlobal("matchMedia", undefined);
    expect(isReducedMotion()).toBe(false);
  });
});

describe("settings shortcut", () => {
  const key = (init: Partial<KeyboardEventInit>) => ({ key: ",", ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...init });

  it("is Ctrl+, or ⌘+, and nothing else", () => {
    expect(isSettingsShortcut(key({ ctrlKey: true }))).toBe(true);
    expect(isSettingsShortcut(key({ metaKey: true }))).toBe(true);
    expect(isSettingsShortcut(key({}))).toBe(false);
    expect(isSettingsShortcut(key({ ctrlKey: true, altKey: true }))).toBe(false);
    expect(isSettingsShortcut(key({ ctrlKey: true, shiftKey: true }))).toBe(false);
    expect(isSettingsShortcut(key({ ctrlKey: true, key: "." }))).toBe(false);
  });

  it("opens settings from anywhere and stops the browser's own handling; the latest callback runs", () => {
    const calls: string[] = [];
    const { rerender, unmount } = renderHook(({ tag }) => useSettingsShortcut(() => calls.push(tag)), { initialProps: { tag: "a" } });
    const event = new KeyboardEvent("keydown", { key: ",", ctrlKey: true, cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    rerender({ tag: "b" });
    window.dispatchEvent(new KeyboardEvent("keydown", { key: ",", metaKey: true }));
    expect(calls).toEqual(["a", "b"]);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "," }));
    expect(calls.length).toBe(2);
    unmount();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: ",", ctrlKey: true }));
    expect(calls.length).toBe(2);
  });
});
