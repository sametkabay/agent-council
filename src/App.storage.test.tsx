// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PREFS_KEY } from "@/prefs";
import { installDialogPolyfill, installMatchMedia } from "@/testing/domHelpers";
import { seedModels } from "@/testing/seedModel";
import App from "./App";

const EN_BANNER = "This browser does not allow local storage. Models and history are lost when this tab closes.";
const TR_BANNER = "Bu tarayıcı yerel kayda izin vermiyor. Modeller ve geçmiş bu sekme kapanınca kaybolur.";
const SAVE_ERROR = "Saving to this browser failed. The result is still shown.";
const SAVE_ERROR_TR = "Bu tarayıcıya kayıt başarısız oldu. Sonuç yine de gösteriliyor.";

/** An IndexedDB that refuses to open, as in some private modes. */
const refusingIndexedDb = () =>
  ({
    open() {
      throw new DOMException("Storage is disabled", "InvalidStateError");
    },
  }) as unknown as IDBFactory;

beforeEach(() => {
  installDialogPolyfill();
  installMatchMedia({ "(min-width: 1024px)": true });
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, "", "/");
  globalThis.indexedDB = refusingIndexedDb();
});

afterEach(() => {
  cleanup();
});

/** The banner under the top bar (the home screen's copy). */
const pageNotice = () => document.querySelector(".storage-notice .banner") as HTMLElement | null;
/** The copy inside the History drawer. The drawer is always mounted, so it is found in the DOM even when closed. */
const drawerNotice = () => document.querySelector("dialog.hd .banner") as HTMLElement | null;

describe("storage unavailable (ui-ux-v2 §8.4)", () => {
  it("shows a warning banner with the spec text on the home screen, and not the save-error text", async () => {
    render(<App />);
    await waitFor(() => expect(pageNotice()).not.toBeNull());
    const node = pageNotice() as HTMLElement;
    expect(node.classList.contains("banner--warning")).toBe(true);
    expect(node.getAttribute("role")).toBe("status");
    expect(node.textContent).toContain(EN_BANNER);
    expect(document.body.textContent).not.toContain(SAVE_ERROR);
    // The page's error notice stays empty: this is not a save error.
    expect(document.querySelector("main .notice")).toBeNull();
  });

  it("shows the Turkish text when the locale is Turkish", async () => {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ locale: "tr", theme: "light" }));
    render(<App />);
    await waitFor(() => expect(pageNotice()).not.toBeNull());
    expect(pageNotice()?.textContent).toContain(TR_BANNER);
    expect(document.body.textContent).not.toContain(SAVE_ERROR_TR);
  });

  it("moves into the History drawer while it is open, so a phone still shows it", async () => {
    history.replaceState(null, "", "/#history");
    render(<App />);
    await waitFor(() => expect(drawerNotice()?.textContent).toContain(EN_BANNER));
    expect((document.querySelector("dialog.hd") as HTMLDialogElement).open).toBe(true);
    expect(pageNotice()).toBeNull();
  });

  it("is not shown when the store opens", async () => {
    globalThis.indexedDB = new IDBFactory();
    await seedModels(1);
    render(<App />);
    await screen.findByText("What do you want to ask the council?");
    expect(pageNotice()).toBeNull();
    expect(drawerNotice()).toBeNull();
    expect(document.body.textContent).not.toContain(EN_BANNER);
  });
});
