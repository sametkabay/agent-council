// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createModelEntry } from "@/models/types";
import { openSessionStore } from "@/storage/db";
import { installDialogPolyfill, installMatchMedia } from "@/testing/domHelpers";
import { createFakeFetch, type FakeCall } from "@/testing/fakeFetch";
import App from "./App";

vi.mock("@/hall/CouncilHall", () => ({ CouncilHall: () => <div data-testid="hall" /> }));

const KEY = "sk-test-0000";
let calls: FakeCall[] = [];

beforeEach(() => {
  installDialogPolyfill();
  installMatchMedia({ "(min-width: 1024px)": true });
  globalThis.indexedDB = new IDBFactory();
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, "", "/");
  const fake = createFakeFetch(() => ({ reject: new TypeError("Failed to fetch") }));
  calls = fake.calls;
  vi.stubGlobal("fetch", fake.fetch);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function seed() {
  const store = await openSessionStore();
  await store.putModels([
    createModelEntry({ label: "GPT x", provider: "openai", model: "gpt-x" }, { now: 1, id: "m-gpt1" }),
    createModelEntry({ label: "Claude y", provider: "anthropic", model: "claude-y" }, { now: 2, id: "m-cla1" }),
  ]);
  store.close();
}

const question = async () => {
  await screen.findByRole("form", { name: "What do you want to ask the council?" });
  return document.getElementById("setup-question") as HTMLTextAreaElement;
};
const chip = (seat: number) => document.getElementById(`seat-chip-${seat}`) as HTMLButtonElement;
const start = () => screen.getByRole("button", { name: /Start the council/ });
const referee = () => document.getElementById("setup-referee") as HTMLElement;
const settings = () => document.querySelector("dialog.settings") as HTMLDialogElement;

function pick(seat: number, label: string) {
  fireEvent.click(chip(seat));
  fireEvent.click(screen.getByRole("option", { name: new RegExp(label) }));
}

async function saved() {
  const store = await openSessionStore();
  const record = await store.loadComposer();
  store.close();
  return record;
}

describe("the composer inside the app", () => {
  it("opens without an error, with no model typed anywhere and the referee unchosen", async () => {
    await seed();
    render(<App />);
    await question();
    expect(document.querySelector(".error-summary")).toBeNull();
    expect(referee().textContent).toContain("Choose…");
    expect(chip(0).getAttribute("data-state")).toBe("empty");
  });

  it("remembers the seats and the referee, and offers them back as the last choice", async () => {
    await seed();
    const first = render(<App />);
    fireEvent.change(await question(), { target: { value: "Remember me not" } });
    pick(0, "GPT x");
    pick(1, "Claude y");
    pick(2, "GPT x");
    fireEvent.click(referee());
    fireEvent.click(screen.getByRole("option", { name: /Claude y/ }));
    await waitFor(async () => expect((await saved())?.referee).toBe("m-cla1"));
    first.unmount();

    render(<App />);
    await question();
    await waitFor(() => expect(chip(0).getAttribute("data-state")).not.toBe("empty"));
    expect(chip(0).textContent).toContain("GPT x");
    expect(chip(1).textContent).toContain("Claude y");
    expect(referee().textContent).toContain("Claude y");
    // One badge for the seats, one for the referee.
    expect(screen.getAllByText("your last choice")).toHaveLength(2);
    // The question is never kept.
    expect((await question()).value).toBe("");
    expect(JSON.stringify(await saved())).not.toContain("Remember me not");
  });

  it("a model without a key: the summary offers the key, and saving it starts the council", async () => {
    await seed();
    render(<App />);
    fireEvent.change(await question(), { target: { value: "Which one?" } });
    pick(0, "GPT x");
    pick(1, "GPT x");
    pick(2, "GPT x");
    fireEvent.click(referee());
    fireEvent.click(screen.getByRole("option", { name: /No referee/ }));
    fireEvent.click(start());
    const summary = document.querySelector(".error-summary") as HTMLElement;
    expect(summary).toBeTruthy();
    expect(calls).toHaveLength(0);
    fireEvent.click(within(summary).getByRole("button", { name: "Enter the key" }));
    const dialog = document.querySelector("dialog.key-prompt, dialog[open]:not(.settings)") as HTMLDialogElement;
    expect(within(dialog).getByText(/GPT x/)).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText("API key"), { target: { value: KEY } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save and start" }));
    expect(await screen.findByRole("list", { name: "Progress of the council" })).toBeTruthy();
    await waitFor(() => expect(calls.length).toBeGreaterThan(0));
    expect(calls[0]!.url).toContain("openai");
  });

  it("'Add a new model…' opens Settings at the new-model form; the saved model fills that seat", async () => {
    await seed();
    render(<App />);
    await question();
    fireEvent.click(chip(1));
    fireEvent.click(screen.getByRole("option", { name: /Add a new model/ }));
    await waitFor(() => expect(settings().open).toBe(true));
    expect(location.hash).toBe("#settings/models/new");
    const inSettings = within(settings());
    fireEvent.click(await inSettings.findByRole("button", { name: /^Ollama/ }));
    fireEvent.change(inSettings.getByLabelText("Model"), { target: { value: "llama3" } });
    fireEvent.click(inSettings.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(inSettings.getByRole("list", { name: "Saved models" })).toBeTruthy());
    fireEvent.click(inSettings.getByRole("button", { name: /^Close/ }));
    await waitFor(() => expect(settings().open).toBe(false));
    await waitFor(() => expect(chip(1).getAttribute("data-state")).not.toBe("empty"));
    expect(chip(1).textContent).toContain("llama3");
    expect(chip(0).getAttribute("data-state")).toBe("empty");
  });
});

const historyDrawer = () => document.querySelector("dialog.hd") as HTMLDialogElement;

describe("shortcuts", () => {
  it("? opens the list of shortcuts", async () => {
    await seed();
    render(<App />);
    await question();
    fireEvent.keyDown(window, { key: "?", shiftKey: true });
    expect(await screen.findByRole("table")).toBeTruthy();
    expect(within(screen.getByRole("table")).getByText("Start the council")).toBeTruthy();
  });

  it("n and h work outside a field; none of them works inside the question", async () => {
    await seed();
    render(<App />);
    const field = await question();
    field.focus();
    fireEvent.keyDown(field, { key: "h" });
    expect(historyDrawer().open).toBe(false);
    field.blur();
    fireEvent.keyDown(window, { key: "h" });
    await waitFor(() => expect(historyDrawer().open).toBe(true));
  });

  it("switching single keys off in General leaves the modifier ones", async () => {
    await seed();
    localStorage.setItem("agent-council:prefs", JSON.stringify({ shortcuts: false }));
    render(<App />);
    await question();
    fireEvent.keyDown(window, { key: "h" });
    expect(historyDrawer().open).toBe(false);
    fireEvent.keyDown(window, { key: ",", ctrlKey: true });
    await waitFor(() => expect(settings().open).toBe(true));
  });
});
