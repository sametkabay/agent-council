// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useHashRoute } from "./useHashRoute.ts";

function reset(hash = "") {
  history.replaceState(null, "", `/${hash}`);
}

beforeEach(() => reset());
afterEach(cleanup);

describe("useHashRoute", () => {
  it("starts closed on a plain address", () => {
    const { result } = renderHook(() => useHashRoute());
    expect(result.current.route.settings).toBeNull();
  });

  it("opens straight from a deep link", () => {
    reset("#settings/data");
    const { result } = renderHook(() => useHashRoute());
    expect(result.current.route.settings).toEqual({ tab: "data", sub: null });
  });

  it("openSettings pushes an entry, so one back closes it", async () => {
    const length = history.length;
    const { result } = renderHook(() => useHashRoute());
    act(() => result.current.openSettings());
    expect(location.hash).toBe("#settings/general");
    expect(result.current.route.settings?.tab).toBe("general");
    expect(history.length).toBe(length + 1);
    act(() => history.back());
    await waitFor(() => expect(result.current.route.settings).toBeNull());
    expect(location.hash).toBe("");
  });

  it("opens on a given tab and sub state", () => {
    const { result } = renderHook(() => useHashRoute());
    act(() => result.current.openSettings("models", "new"));
    expect(result.current.route.settings).toEqual({ tab: "models", sub: "new" });
    expect(location.hash).toBe("#settings/models/new");
  });

  it("switching tabs replaces the entry, so back still closes the dialog in one step", async () => {
    const { result } = renderHook(() => useHashRoute());
    act(() => result.current.openSettings());
    const length = history.length;
    act(() => result.current.selectSettingsTab("about"));
    expect(result.current.route.settings?.tab).toBe("about");
    expect(history.length).toBe(length);
    act(() => history.back());
    await waitFor(() => expect(result.current.route.settings).toBeNull());
  });

  it("opening again while open only changes the tab", () => {
    const { result } = renderHook(() => useHashRoute());
    act(() => result.current.openSettings());
    const length = history.length;
    act(() => result.current.openSettings("models"));
    expect(history.length).toBe(length);
    expect(result.current.route.settings?.tab).toBe("models");
  });

  it("closeOverlay goes back when this app opened the overlay", async () => {
    const { result } = renderHook(() => useHashRoute());
    act(() => result.current.openSettings());
    act(() => result.current.closeOverlay());
    await waitFor(() => expect(result.current.route.settings).toBeNull());
    expect(location.hash).toBe("");
  });

  it("closeOverlay on a deep link clears the hash and stays on the page", () => {
    reset("#settings/general");
    const length = history.length;
    const { result } = renderHook(() => useHashRoute());
    act(() => result.current.closeOverlay());
    expect(result.current.route.settings).toBeNull();
    expect(location.hash).toBe("");
    expect(history.length).toBe(length);
  });

  it("closeOverlay with nothing open does nothing", () => {
    const { result } = renderHook(() => useHashRoute());
    act(() => result.current.closeOverlay());
    expect(result.current.route.settings).toBeNull();
  });

  it("follows the address bar when the user edits the hash", () => {
    const { result } = renderHook(() => useHashRoute());
    act(() => {
      location.hash = "#settings/models";
    });
    return waitFor(() => expect(result.current.route.settings?.tab).toBe("models"));
  });

  it("openHistory pushes #history, and one back closes the drawer", async () => {
    const length = history.length;
    const { result } = renderHook(() => useHashRoute());
    act(() => result.current.openHistory());
    expect(location.hash).toBe("#history");
    expect(result.current.route.history).toBe(true);
    expect(history.length).toBe(length + 1);
    act(() => history.back());
    await waitFor(() => expect(result.current.route.history).toBe(false));
  });

  it("History opens from a deep link and closeOverlay clears it without leaving the page", () => {
    reset("#history");
    const length = history.length;
    const { result } = renderHook(() => useHashRoute());
    expect(result.current.route.history).toBe(true);
    act(() => result.current.closeOverlay());
    expect(result.current.route.history).toBe(false);
    expect(location.hash).toBe("");
    expect(history.length).toBe(length);
  });

  it("History and Settings replace one another instead of stacking", () => {
    const { result } = renderHook(() => useHashRoute());
    act(() => result.current.openHistory());
    const length = history.length;
    act(() => result.current.openSettings("models"));
    expect(history.length).toBe(length);
    expect(result.current.route.history).toBe(false);
    expect(result.current.route.settings?.tab).toBe("models");
    act(() => result.current.openHistory());
    expect(history.length).toBe(length);
    expect(result.current.route.history).toBe(true);
    expect(result.current.route.settings).toBeNull();
  });
});
