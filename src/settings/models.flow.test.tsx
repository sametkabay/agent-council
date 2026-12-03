// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createModelEntry, MODEL_LIMIT, type ModelDraft } from "@/models/types";
import { openSessionStore } from "@/storage/db";
import { installDialogPolyfill, installMatchMedia } from "@/testing/domHelpers";
import { createFakeFetch, type FakeCall, type FakeReply } from "@/testing/fakeFetch";
import { createMockModel } from "@/core/mockModel";
import { runCouncil } from "@/core/engine";
import { testConfig } from "@/testing/testConfig";
import App from "@/App";

vi.mock("@/hall/CouncilHall", () => ({ CouncilHall: () => <div data-testid="hall" /> }));

const KEY = "sk-test-0000";
const OTHER_KEY = "sk-test-1111";
const settings = () => document.querySelector("dialog.settings") as HTMLDialogElement;
const confirmDialog = () => document.querySelector("dialog.confirm") as HTMLDialogElement;
const inSettings = () => within(settings());
const inConfirm = () => within(confirmDialog());

type Handler = (call: FakeCall) => FakeReply;
let handler: Handler = () => ({ reject: new TypeError("Failed to fetch") });
let calls: FakeCall[] = [];

beforeEach(() => {
  installDialogPolyfill();
  installMatchMedia({ "(min-width: 1024px)": true });
  globalThis.indexedDB = new IDBFactory();
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, "", "/#settings/models");
  calls = [];
  const fake = createFakeFetch((call) => handler(call));
  calls = fake.calls;
  vi.stubGlobal("fetch", fake.fetch);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  handler = () => ({ reject: new TypeError("Failed to fetch") });
});

const change = (element: HTMLElement, value: string) => fireEvent.change(element, { target: { value } });
const click = (element: HTMLElement) => fireEvent.click(element);
const field = (name: string | RegExp) => inSettings().getByLabelText(name) as HTMLInputElement;

async function openApp() {
  render(<App />);
  await waitFor(() => expect(settings().open).toBe(true));
  await waitFor(() => expect(inSettings().queryByRole("tab", { name: "Models", selected: true })).toBeTruthy());
}

const addButton = async () => (await inSettings().findAllByRole("button", { name: /^(Add model|Add your first model)$/ }))[0]!;
const summary = () => document.querySelector(".error-summary") as HTMLElement;

/** Adds a model through the UI: provider card, form, Save. */
async function addPreset(provider: string, model: string, key?: string) {
  click(await addButton());
  click(await inSettings().findByRole("button", { name: new RegExp(`^${provider}`) }));
  await inSettings().findByText(new RegExp(`Add model · ${provider}`));
  if (key !== undefined) change(field("API key"), key);
  change(field("Model"), model);
  click(inSettings().getByRole("button", { name: "Save" }));
  await waitFor(() => expect(inSettings().getByRole("list", { name: "Saved models" })).toBeTruthy());
}

const rows = () => inSettings().queryAllByRole("listitem").filter((li) => li.classList.contains("model-row"));
const rowOf = (name: string) => rows().find((row) => within(row).queryByText(name)) as HTMLElement;
/** Edit, Duplicate and Delete sit behind the row's "⋯" (ui-ux-v3 §4.9): opens it and finds the action. */
const rowAction = (row: HTMLElement, name: string | RegExp): HTMLElement => {
  click(within(row).getByRole("button", { name: /^More actions for / }));
  return inSettings().getByRole("button", { name });
};

/** 30 models in IndexedDB before the app opens. */
async function seedModels(count: number) {
  const store = await openSessionStore();
  await store.putModels(
    Array.from({ length: count }, (_, i) =>
      createModelEntry({ label: `Seed ${i}`, provider: "openai", model: `seed-${i}` } satisfies ModelDraft, { now: 1000 + i }),
    ),
  );
  store.close();
}

describe("Models tab: empty state and the add flow", () => {
  it("starts with the empty state, then provider cards with the experimental badge and note", async () => {
    await openApp();
    expect(await inSettings().findByText("No models yet")).toBeTruthy();
    click(inSettings().getByRole("button", { name: "Add your first model" }));
    expect(location.hash).toBe("#settings/models/new");
    const grid = await inSettings().findByRole("heading", { name: "Choose a provider" });
    expect(grid).toBeTruthy();
    for (const name of ["OpenAI", "Anthropic", "Gemini", "OpenRouter", "Groq", "Mistral", "DeepSeek", "xAI", "Ollama", "Custom endpoint"]) {
      expect(inSettings().getByRole("button", { name: new RegExp(`^${name}`) })).toBeTruthy();
    }
    expect(inSettings().getAllByText("Experimental")).toHaveLength(4);
    expect(inSettings().getByText(/Try OpenRouter or your own proxy/)).toBeTruthy();
  });

  it("adds a preset model: the key goes to the vault (this tab only), a toast says so, the row appears", async () => {
    await openApp();
    await addPreset("OpenAI", "gpt-x", KEY);
    expect(location.hash).toBe("#settings/models");
    // The toast lives inside the open dialog: outside it, the page is inert and nobody could press Undo.
    expect((await screen.findByText(/^Model added: gpt-x/)).closest("dialog.settings")).toBeTruthy();
    const row = rowOf("gpt-x");
    expect(within(row).getByText("In this tab")).toBeTruthy();
    expect(within(row).getByText("Not tested")).toBeTruthy();
    expect(sessionStorage.getItem("agent-council:key:openai")).toBe(KEY);
    expect(localStorage.getItem("agent-council:key:openai")).toBeNull();
  });

  it("remembers on this device only when asked, and says what that means", async () => {
    await openApp();
    click(await inSettings().findByRole("button", { name: "Add your first model" }));
    click(await inSettings().findByRole("button", { name: /^OpenAI/ }));
    await inSettings().findByText("Add model · OpenAI");
    change(field("API key"), KEY);
    expect(inSettings().queryByText(/Stored as plain text/)).toBeNull();
    click(inSettings().getByRole("checkbox", { name: "Remember on this device" }));
    expect(inSettings().getByText(/Stored as plain text/)).toBeTruthy();
    change(field("Model"), "gpt-x");
    click(inSettings().getByRole("button", { name: "Save" }));
    await waitFor(() => expect(localStorage.getItem("agent-council:key:openai")).toBe(KEY));
    expect(within(await waitFor(() => rowOf("gpt-x"))).getByText("Remembered on this device")).toBeTruthy();
  });

  it("the second model of a provider asks for no key; 'Change' brings the key field back", async () => {
    await openApp();
    await addPreset("OpenAI", "gpt-x", KEY);
    click(inSettings().getByRole("button", { name: "Add model" }));
    click(await inSettings().findByRole("button", { name: /^OpenAI/ }));
    await inSettings().findByText("Add model · OpenAI");
    expect(inSettings().getByTestId("saved-key").textContent).toContain("A saved OpenAI key will be used");
    expect(inSettings().queryByLabelText("API key")).toBeNull();
    click(inSettings().getByRole("button", { name: "Change" }));
    expect(field("API key")).toBeTruthy();
    click(inSettings().getByRole("button", { name: "Use the saved key" }));
    expect(inSettings().getByTestId("saved-key")).toBeTruthy();
    change(field("Model"), "gpt-y");
    click(inSettings().getByRole("button", { name: "Save" }));
    await waitFor(() => expect(rows()).toHaveLength(2));
    expect(sessionStorage.getItem("agent-council:key:openai")).toBe(KEY);
  });

  it("the name follows the model id until it is edited", async () => {
    await openApp();
    click(await inSettings().findByRole("button", { name: "Add your first model" }));
    click(await inSettings().findByRole("button", { name: /^Ollama/ }));
    await inSettings().findByText("Add model · Ollama");
    change(field("Model"), "llama3");
    expect(field("Display name").value).toBe("llama3");
    change(field("Display name"), "My Llama");
    change(field("Model"), "llama3.1");
    expect(field("Display name").value).toBe("My Llama");
    // Ollama needs no key, shows its address and does not ask for one.
    expect(inSettings().queryByLabelText("API key")).toBeNull();
    expect(field("Base URL").value).toBe("http://localhost:11434/v1");
    click(inSettings().getByRole("button", { name: "Save" }));
    await waitFor(() => expect(within(rowOf("My Llama")).getByText("No key needed")).toBeTruthy());
  });

  it("an Anthropic model has no model list to fetch and says so", async () => {
    await openApp();
    click(await inSettings().findByRole("button", { name: "Add your first model" }));
    click(await inSettings().findByRole("button", { name: /^Anthropic/ }));
    await inSettings().findByText("Add model · Anthropic");
    expect(inSettings().queryByRole("button", { name: "Fetch models" })).toBeNull();
    expect(inSettings().getByText(/no model list/)).toBeTruthy();
  });

  it("'Change provider' goes back to the cards; the list button leaves", async () => {
    await openApp();
    click(await inSettings().findByRole("button", { name: "Add your first model" }));
    click(await inSettings().findByRole("button", { name: /^OpenAI/ }));
    click(await inSettings().findByRole("button", { name: "Change provider" }));
    expect(await inSettings().findByRole("heading", { name: "Choose a provider" })).toBeTruthy();
    click(inSettings().getByRole("button", { name: "Models" }));
    expect(await inSettings().findByText("No models yet")).toBeTruthy();
    expect(location.hash).toBe("#settings/models");
  });

  it("validation: a summary of what is wrong, with links to the fields", async () => {
    await openApp();
    click(await inSettings().findByRole("button", { name: "Add your first model" }));
    click(await inSettings().findByRole("button", { name: /^OpenAI/ }));
    await inSettings().findByText("Add model · OpenAI");
    click(inSettings().getByRole("button", { name: "Save" }));
    await waitFor(() => expect(summary()).toBeTruthy());
    const errors = within(summary());
    expect(errors.getByText("Enter the API key.")).toBeTruthy();
    expect(errors.getByText("Type a model id.")).toBeTruthy();
    click(errors.getByText("Type a model id."));
    expect(document.activeElement).toBe(field("Model"));
    expect(rows()).toHaveLength(0);
  });
});

describe("Models tab: a custom endpoint", () => {
  async function openCustom() {
    await openApp();
    click(await inSettings().findByRole("button", { name: "Add your first model" }));
    click(await inSettings().findByRole("button", { name: /^Custom endpoint/ }));
    await inSettings().findByText("Add model · Custom endpoint (OpenAI compatible)");
  }

  it("takes a localhost address with no auth, fetches the list, picks from it, tests, saves", async () => {
    handler = (call) => {
      if (call.url === "http://localhost:1234/v1/models") return { json: { data: [{ id: "llama-b" }, { id: "llama-a" }] } };
      return { status: 500, json: {} };
    };
    await openCustom();
    click(inSettings().getByRole("radio", { name: "None" }));
    expect(inSettings().queryByLabelText("API key")).toBeNull();
    change(field("Base URL"), "http://localhost:1234/v1/");
    click(inSettings().getByRole("button", { name: "Fetch models" }));
    expect(await inSettings().findByText(/2 models found/)).toBeTruthy();
    expect(calls[0]?.url).toBe("http://localhost:1234/v1/models");
    expect(calls[0]?.headers.authorization).toBeUndefined();
    fireEvent.focus(field("Model"));
    fireEvent.keyDown(field("Model"), { key: "ArrowDown" });
    const list = await screen.findByRole("listbox", { name: "Models from the provider" });
    expect(within(list).getAllByRole("option").map((o) => o.textContent)).toEqual(["llama-a", "llama-b"]);
    click(within(list).getByRole("option", { name: "llama-b" }));
    expect(field("Model").value).toBe("llama-b");
    expect(field("Display name").value).toBe("llama-b");

    click(inSettings().getByRole("button", { name: "Test connection" }));
    const result = await screen.findByTestId("form-test");
    expect(result.textContent).toMatch(/Tested · \d+ ms/);
    click(inSettings().getByRole("button", { name: "Save" }));
    await waitFor(() => expect(rows()).toHaveLength(1));
    const row = rowOf("llama-b");
    expect(within(row).getByText(/Tested · \d+ ms/)).toBeTruthy();
    expect(within(row).getByText("No key needed")).toBeTruthy();
    expect(row.textContent).toContain("localhost:1234");
  });

  it("refuses http://example.com in words, and warns about the request path", async () => {
    await openCustom();
    click(inSettings().getByRole("radio", { name: "None" }));
    change(field("Model"), "m");
    change(field("Base URL"), "http://example.com/v1");
    click(inSettings().getByRole("button", { name: "Save" }));
    await waitFor(() => expect(summary()).toBeTruthy());
    const errors = within(summary());
    expect(errors.getByText(/Use https:\/\//)).toBeTruthy();
    expect(rows()).toHaveLength(0);
    change(field("Base URL"), "https://gw.example/v1/chat/completions");
    expect(inSettings().getByText(/Write the root URL/)).toBeTruthy();
  });

  it("a CORS failure is said in human words, in the form and then on the row", async () => {
    await openCustom();
    click(inSettings().getByRole("radio", { name: "None" }));
    change(field("Base URL"), "https://gw.example/v1");
    change(field("Model"), "m");
    click(inSettings().getByRole("button", { name: "Fetch models" }));
    expect(await screen.findAllByText(/Could not load the list: Could not reach it from the browser/)).not.toHaveLength(0);
    click(inSettings().getByRole("button", { name: "Test connection" }));
    const result = await screen.findByTestId("form-test");
    expect(result.textContent).toContain("Could not reach it from the browser. The provider may not allow browser requests (CORS).");
    click(inSettings().getByRole("button", { name: "Save" }));
    await waitFor(() => expect(rows()).toHaveLength(1));
    const row = rowOf("m");
    expect(within(row).getByText("Failed: CORS / network error")).toBeTruthy();
    expect(within(row).getByText(/Could not reach it from the browser/)).toBeTruthy();
  });

  it("a local server that is down gets the Ollama hint", async () => {
    await openCustom();
    click(inSettings().getByRole("radio", { name: "None" }));
    change(field("Base URL"), "http://localhost:1234/v1");
    change(field("Model"), "m");
    click(inSettings().getByRole("button", { name: "Test connection" }));
    expect((await screen.findByTestId("form-test")).textContent).toContain("OLLAMA_ORIGINS");
  });

  it("extra headers: names are checked, values are secrets kept in the vault and never in the model", async () => {
    await openCustom();
    change(field("Base URL"), "https://gw.example/v1");
    change(field("API key"), KEY);
    change(field("Model"), "m");
    const details = inSettings().getByText("Advanced").closest("details") as HTMLDetailsElement;
    details.open = true;
    click(inSettings().getByRole("button", { name: "Add header" }));
    change(field("Header name"), "Cookie");
    change(field("Header value"), "tenant-secret-value-1");
    click(inSettings().getByRole("button", { name: "Save" }));
    await waitFor(() => expect(inSettings().getAllByText("This header cannot be set (host, content-length, cookie).").length).toBeGreaterThan(0));
    change(inSettings().getAllByLabelText("Header name")[0]!, "X-Tenant");
    click(inSettings().getByRole("button", { name: "Save" }));
    await waitFor(() => expect(rows()).toHaveLength(1));
    const store = await openSessionStore();
    const stored = JSON.stringify(await store.listModels());
    store.close();
    expect(stored).toContain("X-Tenant");
    expect(stored).not.toContain("tenant-secret-value-1");
    expect(stored).not.toContain(KEY);
    expect(Object.keys(sessionStorage).some((name) => name.endsWith("#h:x-tenant"))).toBe(true);
  });

  it("at most 8 extra headers", async () => {
    await openCustom();
    inSettings().getByText("Advanced").closest("details")!.open = true;
    for (let i = 0; i < 12; i += 1) click(inSettings().getByRole("button", { name: "Add header" }));
    expect(inSettings().getAllByLabelText("Header name")).toHaveLength(8);
  });
});

describe("Models tab: testing, editing, duplicating, deleting", () => {
  it("tests a row: running, then the result with its time; a failure keeps its words and code", async () => {
    handler = () => ({ json: { data: [{ id: "gpt-x" }] } });
    await openApp();
    await addPreset("OpenAI", "gpt-x", KEY);
    click(within(rowOf("gpt-x")).getByRole("button", { name: "Test gpt-x" }));
    await waitFor(() => expect(within(rowOf("gpt-x")).getByText(/Tested · \d+ ms/)).toBeTruthy());
    expect(calls.at(-1)?.url).toBe("https://api.openai.com/v1/models");
    expect(calls.at(-1)?.headers.authorization).toBe(`Bearer ${KEY}`);

    handler = () => ({ status: 401, json: { error: { message: `bad key ${KEY}` } } });
    click(within(rowOf("gpt-x")).getByRole("button", { name: "Test gpt-x" }));
    await waitFor(() => expect(within(rowOf("gpt-x")).getByText("Failed: Key rejected")).toBeTruthy());
    expect(within(rowOf("gpt-x")).getByText("The key is invalid or has no access to this model.")).toBeTruthy();
    // The provider's own words, which may echo a key, are never shown or kept.
    expect(settings().textContent).not.toContain("bad key");
  });

  it("each error code of the table has its sentence", async () => {
    await openApp();
    await addPreset("OpenAI", "gpt-x", KEY);
    const expected: Array<[number, string]> = [
      [404, "Model or address not found. Check the model id and the base URL."],
      [429, "Rate or quota limit. Try again in a moment."],
      [503, "The provider is not responding right now."],
    ];
    for (const [status, text] of expected) {
      handler = () => ({ status, json: {} });
      click(within(rowOf("gpt-x")).getByRole("button", { name: "Test gpt-x" }));
      await waitFor(() => expect(within(rowOf("gpt-x")).getByText(text)).toBeTruthy());
    }
  });

  it("a model with no key reports it instead of calling out; the chip opens the form at the key field", async () => {
    await openApp();
    await addPreset("OpenAI", "gpt-x", KEY);
    sessionStorage.clear();
    // A new tab: the model is still there, its key is not. The row re-reads on the next change.
    click(within(rowOf("gpt-x")).getByRole("button", { name: "Test gpt-x" }));
    await waitFor(() => expect(within(rowOf("gpt-x")).getByText("Failed: No key")).toBeTruthy());
    expect(calls).toHaveLength(0);
    const chip = within(rowOf("gpt-x")).getByRole("button", { name: "No key" });
    click(chip);
    expect(await inSettings().findByText("Edit gpt-x")).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(field("API key")));
  });

  it("edits a model: the form starts filled, saving keeps the id and says so", async () => {
    await openApp();
    await addPreset("OpenAI", "gpt-x", KEY);
    const id = rowOf("gpt-x").dataset.modelId;
    click(rowAction(rowOf("gpt-x"), "Edit gpt-x"));
    expect(location.hash).toBe(`#settings/models/${id}`);
    expect(await inSettings().findByText("Edit gpt-x")).toBeTruthy();
    expect(field("Model").value).toBe("gpt-x");
    change(field("Display name"), "Fast GPT");
    click(inSettings().getByRole("button", { name: "Save" }));
    await waitFor(() => expect(rowOf("Fast GPT")).toBeTruthy());
    expect(rowOf("Fast GPT").dataset.modelId).toBe(id);
    expect(await screen.findByText("Model saved: Fast GPT")).toBeTruthy();
  });

  it("an address that names no model shows the list", async () => {
    history.replaceState(null, "", "/#settings/models/m-nothing");
    await openApp();
    await waitFor(() => expect(location.hash).toBe("#settings/models"));
    expect(await inSettings().findByText("No models yet")).toBeTruthy();
  });

  it("changing a shared key names how many models use it and waits for a yes", async () => {
    await openApp();
    await addPreset("OpenAI", "gpt-x", KEY);
    await addPreset("OpenAI", "gpt-y");
    expect(rows()).toHaveLength(2);

    click(rowAction(rowOf("gpt-x"), "Edit gpt-x"));
    await inSettings().findByText("Edit gpt-x");
    click(inSettings().getByRole("button", { name: "Change" }));
    change(field("API key"), OTHER_KEY);
    click(inSettings().getByRole("button", { name: "Save" }));
    await waitFor(() => expect(confirmDialog().open).toBe(true));
    expect(inConfirm().getByText("This key is used by 2 OpenAI models. Change it for all of them?")).toBeTruthy();
    click(inConfirm().getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(confirmDialog().open).toBe(false));
    expect(sessionStorage.getItem("agent-council:key:openai")).toBe(KEY);
    expect(inSettings().getByText("Edit gpt-x")).toBeTruthy();

    click(inSettings().getByRole("button", { name: "Save" }));
    await waitFor(() => expect(confirmDialog().open).toBe(true));
    click(inConfirm().getByRole("button", { name: "Change for all" }));
    await waitFor(() => expect(sessionStorage.getItem("agent-council:key:openai")).toBe(OTHER_KEY));
    await waitFor(() => expect(rows()).toHaveLength(2));
  });

  it("duplicates: same provider, new model id; a custom endpoint's copy starts with its key", async () => {
    await openApp();
    await addPreset("OpenAI", "gpt-x", KEY);
    click(rowAction(rowOf("gpt-x"), "Duplicate gpt-x"));
    await inSettings().findByText("Add model · OpenAI");
    expect(field("Model").value).toBe("");
    expect(inSettings().getByTestId("saved-key")).toBeTruthy();
    // A copy cannot change provider: it is a copy of this one.
    expect(inSettings().queryByRole("button", { name: "Change provider" })).toBeNull();
    change(field("Model"), "gpt-y");
    click(inSettings().getByRole("button", { name: "Save" }));
    await waitFor(() => expect(rows()).toHaveLength(2));

    click(inSettings().getByRole("button", { name: "Add model" }));
    click(await inSettings().findByRole("button", { name: /^Custom endpoint/ }));
    await inSettings().findByText(/Add model · Custom endpoint/);
    change(field("Base URL"), "https://gw.example/v1");
    change(field("API key"), KEY);
    change(field("Model"), "g1");
    click(inSettings().getByRole("button", { name: "Save" }));
    await waitFor(() => expect(rows()).toHaveLength(3));
    click(rowAction(rowOf("g1"), "Duplicate g1"));
    await inSettings().findByText(/Add model · Custom endpoint/);
    expect(field("Base URL").value).toBe("https://gw.example/v1");
    expect(inSettings().getByTestId("saved-key").textContent).toContain("The key of the model you copied will be used");
    change(field("Model"), "g2");
    click(inSettings().getByRole("button", { name: "Save" }));
    await waitFor(() => expect(rows()).toHaveLength(4));
    const slots = Object.keys(sessionStorage).filter((name) => name.startsWith("agent-council:key:custom:"));
    expect(slots).toHaveLength(2);
    expect(slots.map((name) => sessionStorage.getItem(name))).toEqual([KEY, KEY]);
  });

  it("the focus follows the row's ⋯: Edit and Duplicate give it to the form and back, Delete to the next row (AGE-227)", async () => {
    await openApp();
    await addPreset("OpenAI", "gpt-x", KEY);
    await addPreset("OpenAI", "gpt-y");
    const more = (name: string) => within(rowOf(name)).getByRole("button", { name: /^More actions for / });

    click(rowAction(rowOf("gpt-x"), "Edit gpt-x"));
    await inSettings().findByText("Edit gpt-x");
    await waitFor(() => expect(document.activeElement).toBe(field("Model")));
    click(inSettings().getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(document.activeElement).toBe(more("gpt-x")));

    click(rowAction(rowOf("gpt-x"), "Edit gpt-x"));
    await inSettings().findByText("Edit gpt-x");
    change(field("Display name"), "Fast GPT");
    click(inSettings().getByRole("button", { name: "Save" }));
    await waitFor(() => expect(document.activeElement).toBe(more("Fast GPT")));

    click(rowAction(rowOf("gpt-y"), "Duplicate gpt-y"));
    await inSettings().findByText("Add model · OpenAI");
    await waitFor(() => expect(document.activeElement).toBe(field("Model")));
    click(inSettings().getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(document.activeElement).toBe(more("gpt-y")));

    click(rowAction(rowOf("Fast GPT"), "Delete Fast GPT"));
    await waitFor(() => expect(rows()).toHaveLength(1));
    await waitFor(() => expect(document.activeElement).toBe(more("gpt-y")));
    click(rowAction(rowOf("gpt-y"), "Delete gpt-y"));
    await waitFor(() => expect(rows()).toHaveLength(0));
    await waitFor(() => expect(document.activeElement).toBe(inSettings().getByRole("button", { name: "Add your first model" })));
  });

  it("deletes at once and brings the model back on Undo, its custom key included", async () => {
    await openApp();
    click(await inSettings().findByRole("button", { name: "Add your first model" }));
    click(await inSettings().findByRole("button", { name: /^Custom endpoint/ }));
    await inSettings().findByText(/Add model · Custom endpoint/);
    change(field("Base URL"), "https://gw.example/v1");
    change(field("API key"), KEY);
    change(field("Model"), "g1");
    click(inSettings().getByRole("button", { name: "Save" }));
    await waitFor(() => expect(rows()).toHaveLength(1));

    click(rowAction(rowOf("g1"), "Delete g1"));
    await waitFor(() => expect(rows()).toHaveLength(0));
    expect(await inSettings().findByText("No models yet")).toBeTruthy();
    expect(JSON.stringify(Object.entries(sessionStorage))).not.toContain(KEY);
    click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(JSON.stringify(Object.entries(sessionStorage))).toContain(KEY);
  });

  it("holds 30: Add and Duplicate say why they do not work", async () => {
    await seedModels(MODEL_LIMIT);
    await openApp();
    await waitFor(() => expect(rows()).toHaveLength(MODEL_LIMIT));
    expect(inSettings().getByText("Models (30/30)")).toBeTruthy();
    const add = inSettings().getByRole("button", { name: "Add model" });
    expect(add.getAttribute("aria-disabled")).toBe("true");
    click(add);
    expect(location.hash).toBe("#settings/models");
    const copy = rowAction(rows()[0]!, /^Duplicate\. The library holds at most 30 models\. Delete one to add another\.$/);
    expect(copy.getAttribute("aria-disabled")).toBe("true");
    click(copy);
    expect(location.hash).toBe("#settings/models");
    fireEvent.keyDown(copy, { key: "Escape" });
    // Delete one and the limit lifts.
    click(rowAction(rows()[0]!, /^Delete/));
    await waitFor(() => expect(inSettings().getByRole("button", { name: "Add model" }).getAttribute("aria-disabled")).toBeNull());
  });

  it("a library that cannot be opened works in memory and says so", async () => {
    globalThis.indexedDB = {
      open: () => {
        throw new Error("blocked");
      },
    } as unknown as IDBFactory;
    await openApp();
    expect(await inSettings().findByText(/Models are kept only until this tab closes/)).toBeTruthy();
    await addPreset("OpenAI", "gpt-x", KEY);
    expect(rows()).toHaveLength(1);
  });
});

describe("unsaved changes", () => {
  async function dirtyForm() {
    await openApp();
    click(await inSettings().findByRole("button", { name: "Add your first model" }));
    click(await inSettings().findByRole("button", { name: /^OpenAI/ }));
    await inSettings().findByText("Add model · OpenAI");
    change(field("Model"), "gpt-x");
  }
  const pressEsc = () =>
    act(() => {
      settings().dispatchEvent(new Event("cancel", { cancelable: true }));
    });

  it("closing with Esc asks first; Cancel keeps the form, Discard closes", async () => {
    await dirtyForm();
    pressEsc();
    await waitFor(() => expect(confirmDialog().open).toBe(true));
    expect(inConfirm().getByText("Changes not saved")).toBeTruthy();
    click(inConfirm().getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(confirmDialog().open).toBe(false));
    expect(settings().open).toBe(true);
    expect(field("Model").value).toBe("gpt-x");

    pressEsc();
    await waitFor(() => expect(confirmDialog().open).toBe(true));
    click(inConfirm().getByRole("button", { name: "Discard" }));
    await waitFor(() => expect(settings().open).toBe(false));
  });

  it("an untouched form closes without a question", async () => {
    await openApp();
    click(await inSettings().findByRole("button", { name: "Add your first model" }));
    click(await inSettings().findByRole("button", { name: /^OpenAI/ }));
    await inSettings().findByText("Add model · OpenAI");
    pressEsc();
    await waitFor(() => expect(settings().open).toBe(false));
    expect(confirmDialog()?.open ?? false).toBe(false);
  });

  it("switching tab, the form's own Cancel and Change provider ask too", async () => {
    await dirtyForm();
    click(inSettings().getByRole("tab", { name: "Data" }));
    await waitFor(() => expect(confirmDialog().open).toBe(true));
    click(inConfirm().getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(confirmDialog().open).toBe(false));
    expect(inSettings().getByRole("tab", { name: "Models", selected: true })).toBeTruthy();

    click(inSettings().getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(confirmDialog().open).toBe(true));
    click(inConfirm().getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(confirmDialog().open).toBe(false));

    click(inSettings().getByRole("button", { name: "Change provider" }));
    await waitFor(() => expect(confirmDialog().open).toBe(true));
    click(inConfirm().getByRole("button", { name: "Discard" }));
    expect(await inSettings().findByRole("heading", { name: "Choose a provider" })).toBeTruthy();

    // Leaving a clean provider picker is free, and so is the next tab.
    click(await inSettings().findByRole("tab", { name: "About" }));
    await waitFor(() => expect(inSettings().getByRole("tab", { name: "About", selected: true })).toBeTruthy());
  });
});

describe("Data tab", () => {
  const blobs: Blob[] = [];
  beforeEach(() => {
    blobs.length = 0;
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: (blob: Blob) => (blobs.push(blob), "blob:test"), revokeObjectURL: () => {} }));
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  });

  const file = (text: string, name = "models.json") => new File([text], name, { type: "application/json" });
  const pick = (testId: string, selected: File) => {
    const input = settings().querySelector(`[data-testid="${testId}"]`) as HTMLInputElement;
    fireEvent.change(input, { target: { files: [selected] } });
  };
  const modelsFile = (models: unknown[], extra: Record<string, unknown> = {}) =>
    JSON.stringify({ format: "agent-council/models", version: 1, exportedAt: "2026-11-27T00:00:00.000Z", includesKeys: false, models, ...extra });

  it("exports the models without any key, and imports with a summary that counts duplicates", async () => {
    await openApp();
    await addPreset("OpenAI", "gpt-x", KEY);
    click(inSettings().getByRole("tab", { name: "Data" }));
    click(inSettings().getByRole("button", { name: "Export" }));
    expect(await screen.findByText("1 model exported. The file holds no keys.")).toBeTruthy();
    expect(blobs).toHaveLength(1);
    const text = await blobs[0]!.text();
    expect(text).toContain('"model": "gpt-x"');
    expect(text).not.toContain("sk-test");
    expect(text).toContain('"includesKeys": false');

    pick("data-import-input", file(text));
    expect((await inSettings().findByText("0 added, 1 already there")).closest('[role="status"]')).toBeTruthy();
    pick(
      "data-import-input",
      file(modelsFile([{ label: "GPT x", provider: "openai", model: "gpt-x" }, { label: "Mini", provider: "openai", model: "gpt-mini" }, { nope: 1 }])),
    );
    expect(await inSettings().findByText("1 added, 1 already there, 1 skipped as invalid")).toBeTruthy();
    click(inSettings().getByRole("tab", { name: "Models" }));
    await waitFor(() => expect(rows()).toHaveLength(2));
    // An imported model has no key of its own to bring: it shares the provider's.
    expect(within(rowOf("Mini")).getByText("In this tab")).toBeTruthy();
  });

  it("refuses a file that carries a key, one that is not ours, and one over the limit", async () => {
    await openApp();
    // The library opens a moment after the page; an import before that has nothing to import into.
    await inSettings().findByText("No models yet");
    click(inSettings().getByRole("tab", { name: "Data" }));
    pick("data-import-input", file(modelsFile([{ label: "x", provider: "openai", model: "m", apiKey: KEY }])));
    const refused = await inSettings().findByText("The file has a key-like value, so it was refused.");
    expect(refused.closest('[role="alert"]')).toBeTruthy();
    pick("data-import-input", file("{nope"));
    await waitFor(() => expect(inSettings().getByText("Format not recognized.")).toBeTruthy());
    const many = Array.from({ length: MODEL_LIMIT + 1 }, (_, i) => ({ label: `m${i}`, provider: "openai", model: `m${i}` }));
    pick("data-import-input", file(modelsFile(many)));
    await waitFor(() => expect(inSettings().getByText("A file can hold at most 30 models.")).toBeTruthy());
    pick("data-import-input", file("x".repeat(256 * 1024 + 1)));
    await waitFor(() => expect(inSettings().getByText("The file is larger than 256 KB.")).toBeTruthy());
  });

  it("the Models tab imports too, and says the result in a toast", async () => {
    await openApp();
    await inSettings().findByText("No models yet");
    pick("models-import-input", file(modelsFile([{ label: "Mini", provider: "openai", model: "gpt-mini" }])));
    expect(await screen.findByText("1 added")).toBeTruthy();
    await waitFor(() => expect(rows()).toHaveLength(1));
    // Export is a no-op while the library is empty, and says it is not available.
    click(rowAction(rows()[0]!, "Delete Mini"));
    await waitFor(() => expect(rows()).toHaveLength(0));
    expect(inSettings().getByRole("button", { name: "Export" }).getAttribute("aria-disabled")).toBe("true");
  });

  it("forgets every key after a question, and counts the remembered ones", async () => {
    await openApp();
    click(await inSettings().findByRole("button", { name: "Add your first model" }));
    click(await inSettings().findByRole("button", { name: /^OpenAI/ }));
    await inSettings().findByText("Add model · OpenAI");
    change(field("API key"), KEY);
    click(inSettings().getByRole("checkbox", { name: "Remember on this device" }));
    change(field("Model"), "gpt-x");
    click(inSettings().getByRole("button", { name: "Save" }));
    await waitFor(() => expect(rows()).toHaveLength(1));

    click(inSettings().getByRole("tab", { name: "Data" }));
    expect(inSettings().getByTestId("remembered-count").textContent).toBe("Keys remembered on this device: 1");
    click(inSettings().getByRole("button", { name: "Forget all keys" }));
    await waitFor(() => expect(confirmDialog().open).toBe(true));
    click(inConfirm().getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(confirmDialog().open).toBe(false));
    expect(localStorage.getItem("agent-council:key:openai")).toBe(KEY);

    click(inSettings().getByRole("button", { name: "Forget all keys" }));
    await waitFor(() => expect(confirmDialog().open).toBe(true));
    click(inConfirm().getByRole("button", { name: "Forget all keys" }));
    await waitFor(() => expect(localStorage.getItem("agent-council:key:openai")).toBeNull());
    expect(sessionStorage.getItem("agent-council:key:openai")).toBeNull();
    expect(inSettings().getByTestId("remembered-count").textContent).toBe("Keys remembered on this device: 0");
    click(inSettings().getByRole("tab", { name: "Models" }));
    expect(within(rowOf("gpt-x")).getByRole("button", { name: "No key" })).toBeTruthy();
  });

  it("deletes the history after a question", async () => {
    const result = await runCouncil({ question: "Q?", seed: 1, hakemProfileId: null }, createMockModel(1), { sid: "S1" });
    const store = await openSessionStore();
    await store.saveSession(
      {
        sid: "S1",
        createdAt: 1,
        question: "Q?",
        status: "completed",
        winnerSeat: result.winnerSeat,
        config: testConfig(),
        events: result.events,
        lazy: {},
      },
      [],
    );
    store.close();
    await openApp();
    click(inSettings().getByRole("tab", { name: "Data" }));
    click(inSettings().getByRole("button", { name: "Delete all history" }));
    await waitFor(() => expect(confirmDialog().open).toBe(true));
    click(inConfirm().getByRole("button", { name: "Delete all history" }));
    expect(await screen.findByText("History deleted.")).toBeTruthy();
    const reopened = await openSessionStore();
    expect(await reopened.listSessions()).toEqual([]);
    reopened.close();
  });

  it("resets everything only after RESET is typed", async () => {
    await openApp();
    await addPreset("OpenAI", "gpt-x", KEY);
    localStorage.setItem("agent-council:prefs", JSON.stringify({ locale: "en", theme: "dark", motion: "reduce", shortcuts: false }));
    click(inSettings().getByRole("tab", { name: "Data" }));
    click(inSettings().getByRole("button", { name: "Reset all local data" }));
    await waitFor(() => expect(confirmDialog().open).toBe(true));
    const confirmButton = inConfirm().getByRole("button", { name: "Reset all local data" }) as HTMLButtonElement;
    expect(confirmButton.disabled).toBe(true);
    change(inConfirm().getByLabelText("Type RESET to confirm"), "reset");
    expect(confirmButton.disabled).toBe(false);
    click(confirmButton);
    await waitFor(() => expect(settings().open).toBe(false));
    expect(sessionStorage.getItem("agent-council:key:openai")).toBeNull();
    const store = await openSessionStore();
    expect(await store.listModels()).toEqual([]);
    store.close();
    expect(JSON.parse(localStorage.getItem("agent-council:prefs") ?? "{}")).toMatchObject({ theme: "system", motion: "system", shortcuts: true });
  });
});

describe("About tab", () => {
  it("says what the app is, shows the version and starts the demo", async () => {
    await openApp();
    click(inSettings().getByRole("tab", { name: "About" }));
    expect(inSettings().getByText(/No backend and no analytics/)).toBeTruthy();
    expect(inSettings().getByText(/second as a custom endpoint/)).toBeTruthy();
    click(inSettings().getByRole("button", { name: "Watch the demo" }));
    await waitFor(() => expect(settings().open).toBe(false));
  });
  const home = () => document.querySelector("main")?.getAttribute("data-home") ?? null;
  const appScreen = () => document.querySelector(".app")?.getAttribute("data-screen") ?? null;

  it("goes home from a replay and plays one pass of the demo", async () => {
    await openApp();
    await addPreset("OpenAI", "gpt-x", KEY);
    click(inSettings().getByRole("button", { name: "Close settings" }));
    await waitFor(() => expect(settings().open).toBe(false));
    click(screen.getByRole("button", { name: "History" }));
    click(await screen.findByRole("button", { name: /Sample record/ }));
    await waitFor(() => expect(appScreen()).toBe("replay"));
    // Closing the History drawer is a `history.back()`; let it land before the next overlay opens.
    await waitFor(() => expect(location.hash).toBe(""));
    click(screen.getByRole("button", { name: "Settings" }));
    await waitFor(() => expect(settings().open).toBe(true));
    click(await inSettings().findByRole("tab", { name: "About" }));
    click(await inSettings().findByRole("button", { name: "Watch the demo" }));
    await waitFor(() => expect(settings().open).toBe(false));
    expect(appScreen()).toBe("setup");
    expect(home()).toBe("ambient-once");
  });

  it("with no model, watching sets no flag, so the first model still opens the composer", async () => {
    await openApp();
    await waitFor(() => expect(home()).toBe("ambient"));
    click(inSettings().getByRole("tab", { name: "About" }));
    click(inSettings().getByRole("button", { name: "Watch the demo" }));
    await waitFor(() => expect(settings().open).toBe(false));
    expect(home()).toBe("ambient");
    act(() => {
      history.replaceState(null, "", "/#settings/models");
      globalThis.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    await waitFor(() => expect(settings().open).toBe(true));
    await addPreset("OpenAI", "gpt-x", KEY);
    await waitFor(() => expect(home()).toBe("ready"));
  });
});
