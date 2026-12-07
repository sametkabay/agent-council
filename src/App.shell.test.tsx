// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LANGUAGES, LOCALES, translate } from "@/i18n";
import { DARK_QUERY, PREFS_KEY } from "@/prefs";
import { installDialogPolyfill, installMatchMedia, type MediaController } from "@/testing/domHelpers";
import { seedModels } from "@/testing/seedModel";
import App from "./App";

vi.mock("@/hall/CouncilHall", () => ({ CouncilHall: () => <div data-testid="hall" /> }));

const root = document.documentElement;
let media: MediaController;

beforeEach(() => {
  installDialogPolyfill();
  media = installMatchMedia({ "(min-width: 1024px)": true });
  globalThis.indexedDB = new IDBFactory();
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, "", "/");
  for (const attribute of ["data-theme", "data-theme-pref", "data-motion"]) root.removeAttribute(attribute);
  vi.stubGlobal("fetch", () => Promise.reject(new Error("no network in the shell tests")));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const dialog = () => document.querySelector("dialog.settings") as HTMLDialogElement;
const openSettings = () => fireEvent.click(screen.getByRole("button", { name: /^(Settings|Ayarlar)$/ }));
const inDialog = () => within(dialog());

describe("top bar", () => {
  it("has the logo, History, Settings and New session, and no language or theme buttons", async () => {
    render(<App />);
    const bar = within(document.querySelector("header.topbar") as HTMLElement);
    expect(bar.getByRole("button", { name: "Agent Council, home" })).toBeTruthy();
    expect(bar.getByRole("button", { name: "History" })).toBeTruthy();
    expect(bar.getByRole("button", { name: "Settings" })).toBeTruthy();
    expect(bar.getByRole("button", { name: "New session" })).toBeTruthy();
    for (const name of ["TR", "EN", "Light", "Dark", "Aydınlık", "Koyu"]) expect(bar.queryByRole("button", { name })).toBeNull();
  });

  it("History opens a drawer over the home screen with #history, and one back closes it", async () => {
    await seedModels(1);
    render(<App />);
    const drawer = () => document.querySelector("dialog.hd") as HTMLDialogElement;
    await screen.findByText("What do you want to ask the council?");
    expect(drawer().open).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "History" }));
    await waitFor(() => expect(drawer().open).toBe(true));
    expect(location.hash).toBe("#history");
    expect(within(drawer()).getByRole("heading", { name: "History" })).toBeTruthy();
    expect(screen.getByText("What do you want to ask the council?")).toBeTruthy();
    act(() => history.back());
    await waitFor(() => expect(drawer().open).toBe(false));
  });

  it("New session and the logo return to the setup screen from a replay opened in History", async () => {
    // With a model the home screen is the setup screen; with none it is the demo.
    await seedModels(1);
    render(<App />);
    const openSample = async () => {
      fireEvent.click(screen.getByRole("button", { name: "History" }));
      fireEvent.click(await screen.findByRole("button", { name: /Sample record/ }));
      await screen.findByRole("note");
      expect(screen.queryByText("What do you want to ask the council?")).toBeNull();
    };
    await openSample();
    fireEvent.click(screen.getByRole("button", { name: "New session" }));
    expect(await screen.findByText("What do you want to ask the council?")).toBeTruthy();
    await openSample();
    fireEvent.click(screen.getByRole("button", { name: "Agent Council, home" }));
    expect(await screen.findByText("What do you want to ask the council?")).toBeTruthy();
  });
});

describe("Settings dialog", () => {
  it("is closed at first and opens from the top bar button with the address updated", () => {
    render(<App />);
    expect(dialog().open).toBe(false);
    openSettings();
    expect(dialog().open).toBe(true);
    expect(location.hash).toBe("#settings/general");
    expect(inDialog().getByRole("tab", { name: "General" }).getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(inDialog().getByRole("tab", { name: "General" }));
  });

  it("opens with Ctrl+, from anywhere", () => {
    render(<App />);
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: ",", ctrlKey: true, cancelable: true }));
    });
    expect(dialog().open).toBe(true);
  });

  it("a deep link opens it on that tab, and closing keeps the page", async () => {
    history.replaceState(null, "", "/#settings/models");
    render(<App />);
    await waitFor(() => expect(dialog().open).toBe(true));
    expect(inDialog().getByRole("tab", { name: "Models" }).getAttribute("aria-selected")).toBe("true");
    fireEvent.click(inDialog().getByRole("button", { name: "Close settings" }));
    await waitFor(() => expect(dialog().open).toBe(false));
    expect(location.hash).toBe("");
  });

  it("#settings/general opens General", async () => {
    history.replaceState(null, "", "/#settings/general");
    render(<App />);
    await waitFor(() => expect(dialog().open).toBe(true));
    expect(inDialog().getByRole("combobox", { name: "Language" })).toBeTruthy();
    expect(inDialog().queryByRole("radiogroup", { name: "Language" })).toBeNull();
  });

  it("Esc closes it, and the back button of a phone closes it too", async () => {
    render(<App />);
    openSettings();
    act(() => {
      dialog().dispatchEvent(new Event("cancel", { cancelable: true }));
    });
    await waitFor(() => expect(dialog().open).toBe(false));
    expect(location.hash).toBe("");

    openSettings();
    expect(dialog().open).toBe(true);
    act(() => history.back());
    await waitFor(() => expect(dialog().open).toBe(false));
  });

  it("gives focus back to the button that opened it", async () => {
    render(<App />);
    const opener = screen.getByRole("button", { name: "Settings" });
    opener.focus();
    fireEvent.click(opener);
    fireEvent.click(inDialog().getByRole("button", { name: "Close settings" }));
    await waitFor(() => expect(dialog().open).toBe(false));
    expect(document.activeElement).toBe(opener);
  });

  it("the tabs follow the arrow keys, wrap, and write their name in the address", () => {
    render(<App />);
    openSettings();
    const tab = (name: string) => inDialog().getByRole("tab", { name });
    fireEvent.keyDown(tab("General"), { key: "ArrowDown" });
    expect(tab("Models").getAttribute("aria-selected")).toBe("true");
    expect(location.hash).toBe("#settings/models");
    fireEvent.keyDown(tab("Models"), { key: "End" });
    expect(tab("About").getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(tab("About"), { key: "ArrowRight" });
    expect(tab("General").getAttribute("aria-selected")).toBe("true");
    expect(location.hash).toBe("#settings/general");
  });

  it("the tabs sit at the side from 1024 px and along the top below", () => {
    const wide = render(<App />);
    openSettings();
    expect(inDialog().getByRole("tablist").getAttribute("aria-orientation")).toBe("vertical");
    wide.unmount();
    history.replaceState(null, "", "/");
    media.set("(min-width: 1024px)", false);
    render(<App />);
    openSettings();
    expect(inDialog().getByRole("tablist").getAttribute("aria-orientation")).toBe("horizontal");
  });
});

/** Opens the language dropdown and picks a language by its own name. */
function pickLanguage(label: string): void {
  fireEvent.click(inDialog().getByRole("combobox", { name: "Language" }));
  fireEvent.click(screen.getByRole("option", { name: label }));
}

describe("Settings → General", () => {
  it("language applies at once to the whole app and survives a reload", () => {
    const first = render(<App />);
    openSettings();
    pickLanguage("Türkçe");
    expect(root.lang).toBe("tr");
    expect(screen.getByRole("button", { name: "Yeni oturum" })).toBeTruthy();
    expect(inDialog().getByRole("tab", { name: "Genel" })).toBeTruthy();
    expect(JSON.parse(localStorage.getItem(PREFS_KEY) ?? "null").locale).toBe("tr");
    first.unmount();

    render(<App />);
    expect(root.lang).toBe("tr");
    expect(screen.getByRole("button", { name: "Yeni oturum" })).toBeTruthy();
    openSettings();
    expect(screen.getByRole("combobox", { name: "Dil" }).textContent).toContain("Türkçe");
  });

  it("the picker is a dropdown listing the ten languages by their own names, in order", () => {
    render(<App />);
    openSettings();
    const trigger = inDialog().getByRole("combobox", { name: "Language" });
    expect(trigger.textContent).toContain("English");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    const options = screen.getAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual([
      "English", "Türkçe", "Español", "简体中文", "Português", "Français", "Deutsch", "日本語", "한국어", "Русский",
    ]);
    expect(options.map((option) => option.querySelector("[lang]")?.getAttribute("lang"))).toEqual(LOCALES);
    expect(options[0]?.getAttribute("aria-selected")).toBe("true");
  });

  it("every language applies at once: lang, the app's words and the saved choice", () => {
    render(<App />);
    openSettings();
    for (const language of LANGUAGES) {
      fireEvent.click(inDialog().getByRole("combobox"));
      fireEvent.click(screen.getByRole("option", { name: language.label }));
      expect(root.lang, language.code).toBe(language.code);
      expect(JSON.parse(localStorage.getItem(PREFS_KEY) ?? "null").locale).toBe(language.code);
      expect(screen.getByRole("button", { name: translate(language.code, "navNew") }), language.code).toBeTruthy();
      expect(screen.getByRole("combobox", { name: translate(language.code, "genLanguage") }).textContent).toContain(language.label);
    }
  });

  it("a first visit is English even when the browser says Turkish", () => {
    vi.stubGlobal("navigator", { ...globalThis.navigator, language: "tr-TR", languages: ["tr-TR", "tr"] });
    render(<App />);
    expect(root.lang).toBe("en");
    expect(screen.getByRole("button", { name: "New session" })).toBeTruthy();
    expect(JSON.parse(localStorage.getItem(PREFS_KEY) ?? "null").locale).toBe("en");
  });

  it("theme: dark, light and system apply at once and survive a reload", () => {
    const first = render(<App />);
    openSettings();
    fireEvent.click(inDialog().getByRole("radio", { name: "Dark" }));
    expect(root.dataset.theme).toBe("dark");
    fireEvent.click(inDialog().getByRole("radio", { name: "Light" }));
    expect(root.dataset.theme).toBe("light");
    expect(JSON.parse(localStorage.getItem(PREFS_KEY) ?? "null").theme).toBe("light");
    first.unmount();

    render(<App />);
    expect(root.dataset.theme).toBe("light");
    expect(screen.getByRole("radio", { name: "Light" }).getAttribute("aria-checked")).toBe("true");
  });

  it("with Theme = System the page follows the OS without a reload", () => {
    media.set(DARK_QUERY, false);
    render(<App />);
    expect(root.dataset.themePref).toBe("system");
    expect(root.dataset.theme).toBe("light");
    act(() => media.set(DARK_QUERY, true));
    expect(root.dataset.theme).toBe("dark");
    act(() => media.set(DARK_QUERY, false));
    expect(root.dataset.theme).toBe("light");
    openSettings();
    const theme = within(inDialog().getByRole("radiogroup", { name: "Theme" }));
    expect(theme.getByRole("radio", { name: "System" }).getAttribute("aria-checked")).toBe("true");
  });

  it("motion and shortcuts are saved with the rest", () => {
    render(<App />);
    openSettings();
    fireEvent.click(inDialog().getByRole("radio", { name: "Reduce" }));
    expect(root.dataset.motion).toBe("reduce");
    fireEvent.click(inDialog().getByRole("switch", { name: "Keyboard shortcuts" }));
    expect(JSON.parse(localStorage.getItem(PREFS_KEY) ?? "null")).toMatchObject({ motion: "reduce", shortcuts: false });
  });

  it("has Models, Data and About tabs with content of their own", async () => {
    render(<App />);
    openSettings();
    fireEvent.click(inDialog().getByRole("tab", { name: "Models" }));
    expect(await inDialog().findByText("No models yet")).toBeTruthy();
    fireEvent.click(inDialog().getByRole("tab", { name: "Data" }));
    expect(inDialog().getByRole("button", { name: "Reset all local data" })).toBeTruthy();
    fireEvent.click(inDialog().getByRole("tab", { name: "About" }));
    expect(inDialog().getByTestId("app-version").textContent).toMatch(/^Version \d+\.\d+\.\d+/);
  });
});
