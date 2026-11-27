// @vitest-environment jsdom
import sample from "@/demo/sample-session.json";
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { seedModels } from "@/testing/seedModel";
import App from "./App";

vi.mock("@/hall/CouncilHall", () => ({ CouncilHall: () => <div data-testid="hall" /> }));

const fetchSpy = vi.fn(() => Promise.reject(new Error("the demo replay must not call a provider")));

beforeEach(async () => {
  // With a model in the library the home screen is the ready screen, which offers the demo replay.
  globalThis.indexedDB = new IDBFactory();
  await seedModels(1);
  fetchSpy.mockClear();
  vi.stubGlobal("fetch", fetchSpy);
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** The pinned sample record of the History drawer: the recorded council, no provider. */
async function openSample() {
  fireEvent.click(await screen.findByRole("button", { name: "History" }));
  fireEvent.click(await screen.findByRole("button", { name: /Sample record/ }));
}

describe("sample record from History", () => {
  it("opens the recording at seq 0 and steps through it without a single network call", async () => {
    const total = sample.events.length;
    render(<App />);
    await openSample();
    await waitFor(() => expect(document.querySelector(".rp-position")?.textContent).toContain(`seq 0 / ${total}`), { timeout: 3000 });
    expect(screen.getByRole("note").textContent).toContain("no provider calls");

    fireEvent.click(screen.getByRole("button", { name: "Step forward" }));
    fireEvent.click(screen.getByRole("button", { name: "To end" }));
    await waitFor(() => expect(document.querySelector(".rp-position")?.textContent).toContain(`seq ${total} / ${total}`));
    // Below 1280 px the inspector is a drawer; the button opens it.
    fireEvent.click(screen.getByRole("button", { name: "Inspector" }));
    fireEvent.click(screen.getByRole("tab", { name: /Log/ }));

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("leaves the replay for the setup screen", async () => {
    render(<App />);
    await openSample();
    fireEvent.click(await screen.findByRole("button", { name: "Exit" }));
    expect(await screen.findByRole("form", { name: "What do you want to ask the council?" })).toBeTruthy();
  });
});
