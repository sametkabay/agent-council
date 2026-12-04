// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runCouncil } from "@/core/engine";
import { createMockModel } from "@/core/mockModel";
import type { CouncilEvent, ModelClient } from "@/core/types";
import { openSessionStore, type SessionRecord } from "@/storage/db";
import { installDialogPolyfill } from "@/testing/domHelpers";
import { seedModels } from "@/testing/seedModel";
import { testConfig } from "@/testing/testConfig";
import App from "./App";

vi.mock("@/hall/CouncilHall", () => ({ CouncilHall: () => <div data-testid="hall" /> }));

/** A session where seat 1 gave up. `models` are the three seat models, as stored with the session. */
async function failed(sid: string, question: string, models: string[]): Promise<SessionRecord> {
  const broken: ModelClient = {
    async complete(request) {
      if (request.seat === 1) throw new Error("quota exceeded");
      return createMockModel(3).complete(request);
    },
  };
  const error = await runCouncil({ question, agentCount: 3, rounds: 2, seed: 3, hakemProfileId: null }, broken, { sid }).catch(
    (failure: unknown) => failure as { events: CouncilEvent[] },
  );
  const config = testConfig({ seats: models.map((model) => ({ provider: "openai" as const, model })) });
  return { sid, createdAt: Date.now(), question, status: "failed", winnerSeat: null, config, events: error.events, lazy: {} };
}

// The top-bar star count is the one public request of the shell; it is covered in StarButton.test.tsx.
vi.mock("@/ui/starCount", async (original) => ({ ...(await original<typeof import("@/ui/starCount")>()), useStarCount: () => null }));

const fetchSpy = vi.fn(() => Promise.reject(new Error("opening a failed session must not call a provider")));

beforeEach(async () => {
  installDialogPolyfill();
  Element.prototype.scrollIntoView = vi.fn();
  globalThis.indexedDB = new IDBFactory();
  history.replaceState(null, "", "/");
  await seedModels(3); // "Seed 0".."Seed 2", openai models seed-0..seed-2
  const store = await openSessionStore();
  await store.saveSession(await failed("F1", "Whose quota ran out?", ["seed-0", "seed-1", "seed-2"]), []);
  await store.saveSession(await failed("F2", "Which model was retired?", ["seed-0", "retired", "seed-2"]), []);
  store.close();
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

const drawer = () => document.querySelector("dialog.hd") as HTMLDialogElement;
const settings = () => document.querySelector("dialog.settings") as HTMLDialogElement;
const screenName = () => document.querySelector(".app")?.getAttribute("data-screen");

async function openFailed(question: string) {
  render(<App />);
  await screen.findByText("What do you want to ask the council?");
  fireEvent.click(screen.getByRole("button", { name: "History" }));
  fireEvent.click(await within(drawer()).findByRole("button", { name: new RegExp(question) }));
  await waitFor(() => expect(screenName()).toBe("result"));
  await waitFor(() => expect(document.querySelector(".result-failed")).toBeTruthy());
  return within(document.querySelector(".result-failed") as HTMLElement).getByRole("alert");
}

describe("failed session in the app", () => {
  it("Fix the model opens Settings → Models on the row of the model that failed, and tests nothing", async () => {
    const alert = await openFailed("Whose quota ran out");
    fireEvent.click(within(alert).getByRole("button", { name: "Fix the model" }));
    await waitFor(() => expect(settings().open).toBe(true));
    expect(location.hash).toBe("#settings/models");
    const row = await waitFor(() => {
      const found = settings().querySelector<HTMLElement>(".model-row--marked");
      expect(found).toBeTruthy();
      return found as HTMLElement;
    });
    expect(row.textContent).toContain("Seed 1");
    expect(row.textContent).toContain("Not tested");
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
    const testButton = within(row).getByRole("button", { name: /^Test / });
    expect(document.activeElement).toBe(testButton);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("Open the call opens the inspector for that session", async () => {
    const alert = await openFailed("Whose quota ran out");
    fireEvent.click(within(alert).getByRole("button", { name: "Open the call" }));
    await waitFor(() => expect(screenName()).toBe("replay"));
    expect(await screen.findByRole("button", { name: "Inspector" })).toBeTruthy();
  });

  it("a session whose failing model is no longer in the library has Open the call only", async () => {
    const alert = await openFailed("Which model was retired");
    expect(within(alert).getByRole("button", { name: "Open the call" })).toBeTruthy();
    expect(within(alert).queryByRole("button", { name: "Fix the model" })).toBeNull();
  });
});
