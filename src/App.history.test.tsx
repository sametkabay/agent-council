// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMockModel } from "@/core/mockModel";
import { runCouncil } from "@/core/engine";
import { buildExport, metaFromEvents } from "@/replay/io";
import { openSessionStore, type SessionRecord } from "@/storage/db";
import { installDialogPolyfill } from "@/testing/domHelpers";
import { seedModels } from "@/testing/seedModel";
import { testConfig } from "@/testing/testConfig";
import App from "./App";

vi.mock("@/hall/CouncilHall", () => ({ CouncilHall: () => <div data-testid="hall" /> }));

async function record(sid: string, createdAt: number, question: string): Promise<SessionRecord> {
  const result = await runCouncil({ question, seed: 1, hakemProfileId: null }, createMockModel(1), { sid });
  return { sid, createdAt, question, status: "completed", winnerSeat: result.winnerSeat, config: testConfig(), events: result.events, lazy: {} };
}

let saved: SessionRecord[] = [];

beforeEach(async () => {
  installDialogPolyfill();
  globalThis.indexedDB = new IDBFactory();
  history.replaceState(null, "", "/");
  await seedModels(1);
  const now = Date.now();
  saved = [await record("S1", now - 60_000, "Which database for the cache?"), await record("S2", now - 3 * 86_400_000, "Rewrite it in Rust?")];
  const store = await openSessionStore();
  for (const item of saved) await store.saveSession(item, []);
  store.close();
  vi.stubGlobal("fetch", () => Promise.reject(new Error("History must not call a provider")));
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
  vi.restoreAllMocks();
});

const drawer = () => document.querySelector("dialog.hd") as HTMLDialogElement;
const screenName = () => document.querySelector(".app")?.getAttribute("data-screen");

async function openHistory() {
  render(<App />);
  await screen.findByText("What do you want to ask the council?");
  fireEvent.click(screen.getByRole("button", { name: "History" }));
  await within(drawer()).findByText("Which database for the cache?");
}

describe("History drawer in the app", () => {
  it("lists the saved sessions newest first, in their groups, with the winning model", async () => {
    await openHistory();
    expect(within(drawer()).getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Today", "This week"]);
    const rows = [...drawer().querySelectorAll(".hd__row")].map((row) => row.textContent ?? "");
    expect(rows[0]).toContain("Which database for the cache?");
    expect(rows[0]).toMatch(/Winner: \S+/);
    expect(rows[1]).toContain("Rewrite it in Rust?");
  });

  it("a reload on #history lists the sessions, with their groups, instead of staying a skeleton", async () => {
    history.replaceState(null, "", "/#history");
    render(<App />);
    await within(drawer()).findByText("Which database for the cache?");
    expect(drawer().querySelector("[aria-busy=true]")).toBeNull();
    expect(within(drawer()).getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Today", "This week"]);
  });

  it("#history with no usable storage shows the empty state, not a skeleton", async () => {
    history.replaceState(null, "", "/#history");
    vi.stubGlobal("indexedDB", undefined);
    globalThis.indexedDB = undefined as unknown as IDBFactory;
    render(<App />);
    await waitFor(() => expect(drawer()).toBeTruthy());
    await waitFor(() => expect(drawer().querySelector("[aria-busy=true]")).toBeNull());
    expect(within(drawer()).queryAllByRole("button", { name: "Replay" })).toHaveLength(0);
  });

  it("the question opens the result screen, and the drawer closes", async () => {
    await openHistory();
    fireEvent.click(within(drawer()).getByRole("button", { name: /Rewrite it in Rust\?/ }));
    await waitFor(() => expect(screenName()).toBe("result"));
    await waitFor(() => expect(drawer().open).toBe(false));
    expect(await screen.findByText("Rewrite it in Rust?")).toBeTruthy();
    // From the result the inspector opens as a replay with the inspector beside it.
    fireEvent.click(await screen.findByRole("button", { name: /Inspect the process/ }));
    await waitFor(() => expect(screenName()).toBe("replay"));
    expect(await screen.findByRole("button", { name: "Inspector" })).toBeTruthy();
  });

  it("Replay opens a finished saved session on its last step, with the final cards (§4.7)", async () => {
    await openHistory();
    const group = within(drawer()).getByRole("group", { name: "Which database for the cache?" });
    fireEvent.click(within(group).getByRole("button", { name: "Replay" }));
    await waitFor(() => expect(screenName()).toBe("replay"));
    await waitFor(() => expect(document.querySelector(".rp-position")?.textContent).toMatch(/^Step (\d+) \/ \1$/));
    expect(document.querySelector(".rp-position")?.textContent).not.toContain("Step 0 /");
    expect(drawer().open).toBe(false);
  });

  it("the sample record opens the demo replay without a provider call", async () => {
    await openHistory();
    fireEvent.click(within(drawer()).getByRole("button", { name: /Sample record/ }));
    await waitFor(() => expect(screenName()).toBe("replay"));
    await waitFor(() => expect(screen.getByRole("note").textContent).toContain("no provider calls"));
    // The banner names it "Sample record", and it plays by itself from the start (§4.7).
    expect(screen.getByRole("note").textContent).toContain("Sample record");
    expect(await screen.findByRole("button", { name: "Pause" })).toBeTruthy();
    await waitFor(() => expect(document.querySelector(".rp-position")?.textContent).toMatch(/^Step [1-9]/));
  });

  it("Export downloads the session without a key", async () => {
    const created: Blob[] = [];
    vi.stubGlobal("URL", { ...URL, createObjectURL: (blob: Blob) => (created.push(blob), "blob:x"), revokeObjectURL: () => {} });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    await openHistory();
    const group = within(drawer()).getByRole("group", { name: "Which database for the cache?" });
    fireEvent.click(within(group).getByRole("button", { name: "More actions" }));
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    await waitFor(() => expect(created).toHaveLength(1));
    const text = await created[0]!.text();
    expect(text).toContain("agent-council/session");
    expect(drawer().open).toBe(true);
  });

  it("Delete removes it from the list and the store; Undo puts it back in both", async () => {
    await openHistory();
    const group = within(drawer()).getByRole("group", { name: "Rewrite it in Rust?" });
    fireEvent.click(within(group).getByRole("button", { name: "More actions" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(within(drawer()).queryByText("Rewrite it in Rust?")).toBeNull());
    const read = async () => {
      const store = await openSessionStore();
      const list = await store.listSessions();
      store.close();
      return list.map((item) => item.sid);
    };
    expect(await read()).toEqual(["S1"]);
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
    await within(drawer()).findByText("Rewrite it in Rust?");
    expect(await read()).toEqual(["S1", "S2"]);
  });

  it("a file that is not a record is told inside the drawer, which stays open", async () => {
    await openHistory();
    fireEvent.change(within(drawer()).getByTestId("import-input"), { target: { files: [new File(["nope"], "x.json", { type: "application/json" })] } });
    await waitFor(() => expect(drawer().querySelector(".banner")?.textContent).toMatch(/could not be read|not agent-council/));
    expect(drawer().open).toBe(true);
    expect(screenName()).toBe("setup");
  });

  it("an imported record opens in the replay", async () => {
    const first = saved[0]!;
    const meta = metaFromEvents(first.events, first.config)!;
    const file = new File([buildExport(meta, first.events, [], false)], "run.json", { type: "application/json" });
    await openHistory();
    fireEvent.change(within(drawer()).getByTestId("import-input"), { target: { files: [file] } });
    await waitFor(() => expect(screenName()).toBe("replay"));
    await waitFor(() => expect(document.querySelector(".rp-banner")?.textContent).toContain("run.json"));
    await waitFor(() => expect(drawer().open).toBe(false));
  });

  it("the setup screen no longer offers the demo, the demo replay or an import", async () => {
    render(<App />);
    await screen.findByText("What do you want to ask the council?");
    expect(screen.queryByRole("button", { name: "Play the demo (no keys)" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Open demo replay" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Import/ })).toBeNull();
  });
});
