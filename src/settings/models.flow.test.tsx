// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMockModel } from "@/core/mockModel";
import { runCouncil } from "@/core/engine";
import { createModelEntry, MODEL_LIMIT, type ModelDraft } from "@/models/types";
import { ZIBBY_TEXT_MODELS } from "@/providers-http/zibbyModels";
import { openSessionStore } from "@/storage/db";
import { installDialogPolyfill, installMatchMedia } from "@/testing/domHelpers";
import { testConfig } from "@/testing/testConfig";
import App from "@/App";

vi.mock("@/hall/CouncilHall", () => ({ CouncilHall: () => <div data-testid="hall" /> }));

const settings = () => document.querySelector("dialog.settings") as HTMLDialogElement;
const confirmDialog = () => document.querySelector("dialog.confirm") as HTMLDialogElement;
const inSettings = () => within(settings());
const inConfirm = () => within(confirmDialog());
const click = (element: HTMLElement) => fireEvent.click(element);
const change = (element: HTMLElement, value: string) => fireEvent.change(element, { target: { value } });
const field = (name: string | RegExp) => inSettings().getByLabelText(name) as HTMLInputElement | HTMLSelectElement;

beforeEach(() => {
  installDialogPolyfill();
  installMatchMedia({ "(min-width: 1024px)": true });
  globalThis.indexedDB = new IDBFactory();
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, "", "/#settings/models");
});
afterEach(() => {
  cleanup();
});

async function openApp() {
  render(<App />);
  await waitFor(() => expect(settings().open).toBe(true));
  await waitFor(() => expect(inSettings().queryByRole("tab", { name: "Models", selected: true })).toBeTruthy());
  await waitFor(() => expect(inSettings().getByRole("list", { name: "Saved models" })).toBeTruthy());
}

const rows = () => inSettings().queryAllByRole("listitem").filter((li) => li.classList.contains("model-row"));
const rowOf = (name: string) => rows().find((row) => within(row).queryByText(name)) as HTMLElement;
/** Edit, Duplicate and Delete sit behind the row's "⋯". */
const rowAction = (row: HTMLElement, name: string | RegExp): HTMLElement => {
  click(within(row).getByRole("button", { name: /^More actions for / }));
  return inSettings().getByRole("button", { name });
};

/** Fill the library to the limit before the app opens (ids survive Zibby sanitize). */
async function seedModels(count: number) {
  const store = await openSessionStore();
  await store.putModels(
    Array.from({ length: count }, (_, i) =>
      createModelEntry({ label: `Seed ${i}`, provider: "openai", model: `seed-${i}` } satisfies ModelDraft, {
        now: 1000 + i,
      }),
    ),
  );
  store.close();
}

describe("Models tab on the Zibby line", () => {
  it("seeds the catalog with no visitor key chips", async () => {
    await openApp();
    expect(rows()).toHaveLength(ZIBBY_TEXT_MODELS.length);
    expect(inSettings().queryByText("Key missing")).toBeNull();
    expect(sessionStorage.length).toBe(0);
  });

  it("adds another catalog model without an API key field", async () => {
    await openApp();
    click(inSettings().getByRole("button", { name: /^Add model$/ }));
    expect(location.hash).toBe("#settings/models/new");
    expect(inSettings().queryByLabelText("API key")).toBeNull();
    expect(inSettings().getByText(/Pick a Zibby catalog model/i)).toBeTruthy();
    const model = inSettings().getByLabelText("Model") as HTMLSelectElement;
    change(model, "claude-sonnet-5");
    change(inSettings().getByLabelText("Display name"), "My Sonnet");
    click(inSettings().getByRole("button", { name: "Save" }));
    await waitFor(() => expect(inSettings().getByRole("list", { name: "Saved models" })).toBeTruthy());
    expect(inSettings().getByText("My Sonnet")).toBeTruthy();
    expect(sessionStorage.length).toBe(0);
  });

  it("an address that names no model shows the list", async () => {
    history.replaceState(null, "", "/#settings/models/m-nothing");
    await openApp();
    await waitFor(() => expect(location.hash).toBe("#settings/models"));
    expect(inSettings().getByRole("list", { name: "Saved models" })).toBeTruthy();
    expect(rows().length).toBeGreaterThanOrEqual(ZIBBY_TEXT_MODELS.length);
  });

  it("About explains Zibby credits", async () => {
    await openApp();
    click(inSettings().getByRole("tab", { name: "About" }));
    expect(inSettings().getByText(/Zibby holds the model keys/i)).toBeTruthy();
    expect(inSettings().getByTestId("app-version").textContent).toMatch(/^Version \d+\.\d+\.\d+/);
  });

  it("Data tab has no Keys block on the Zibby line", async () => {
    await openApp();
    click(inSettings().getByRole("tab", { name: "Data" }));
    expect(inSettings().queryByRole("button", { name: "Forget all keys" })).toBeNull();
    expect(inSettings().queryByTestId("remembered-count")).toBeNull();
    expect(inSettings().queryByText(/^Keys$/)).toBeNull();
  });

  it("edits and duplicates a catalog row without an API key field", async () => {
    await openApp();
    const row = inSettings().getByText("Claude Haiku").closest("li")!;
    click(within(row).getByRole("button", { name: /^More actions for / }));
    click(inSettings().getByRole("button", { name: /Edit Claude Haiku/i }));
    expect(inSettings().queryByLabelText("API key")).toBeNull();
    change(inSettings().getByLabelText("Display name"), "Haiku seat");
    click(inSettings().getByRole("button", { name: "Save" }));
    await waitFor(() => expect(inSettings().getByText("Haiku seat")).toBeTruthy());

    const edited = inSettings().getByText("Haiku seat").closest("li")!;
    click(within(edited).getByRole("button", { name: /^More actions for / }));
    click(inSettings().getByRole("button", { name: /Duplicate Haiku seat/i }));
    expect(location.hash).toMatch(/\/new$/);
    change(inSettings().getByLabelText("Display name"), "Haiku copy");
    click(inSettings().getByRole("button", { name: "Save" }));
    await waitFor(() => expect(inSettings().getByText("Haiku copy")).toBeTruthy());
  });

  it("deletes a row and restores it with Undo", async () => {
    await openApp();
    const before = rows().length;
    const row = inSettings().getByText("Claude Haiku").closest("li")!;
    click(within(row).getByRole("button", { name: /^More actions for / }));
    click(inSettings().getByRole("button", { name: /Delete Claude Haiku/i }));
    await waitFor(() => expect(rows()).toHaveLength(before - 1));
    click(screen.getByRole("button", { name: /Undo/i }));
    await waitFor(() => expect(rows()).toHaveLength(before));
  });

  it("the focus follows the row's ⋯: Edit and Duplicate give it to the form and back, Delete to the next row", async () => {
    await openApp();
    const more = (name: string) => within(rowOf(name)).getByRole("button", { name: /^More actions for / });

    click(rowAction(rowOf("Claude Haiku"), /Edit Claude Haiku/i));
    await inSettings().findByText(/Edit Claude Haiku/i);
    await waitFor(() => expect(document.activeElement).toBe(field("Model")));
    click(inSettings().getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(document.activeElement).toBe(more("Claude Haiku")));

    click(rowAction(rowOf("Claude Haiku"), /Edit Claude Haiku/i));
    await inSettings().findByText(/Edit Claude Haiku/i);
    change(field("Display name"), "Haiku seat");
    click(inSettings().getByRole("button", { name: "Save" }));
    await waitFor(() => expect(document.activeElement).toBe(more("Haiku seat")));

    click(rowAction(rowOf("Claude Sonnet"), /Duplicate Claude Sonnet/i));
    await waitFor(() => expect(document.activeElement).toBe(field("Model")));
    click(inSettings().getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(document.activeElement).toBe(more("Claude Sonnet")));

    click(rowAction(rowOf("Haiku seat"), /Delete Haiku seat/i));
    await waitFor(() => expect(rows()).toHaveLength(ZIBBY_TEXT_MODELS.length - 1));
    await waitFor(() => expect(document.activeElement).toBe(more("Claude Sonnet")));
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
    expect(rows().length).toBeGreaterThanOrEqual(ZIBBY_TEXT_MODELS.length);
    click(inSettings().getByRole("button", { name: /^Add model$/ }));
    change(field("Display name"), "Memory seat");
    click(inSettings().getByRole("button", { name: "Save" }));
    await waitFor(() => expect(inSettings().getByText("Memory seat")).toBeTruthy());
  });
});

describe("unsaved changes", () => {
  async function dirtyForm() {
    await openApp();
    click(inSettings().getByRole("button", { name: /^Add model$/ }));
    change(field("Display name"), "Draft");
  }
  const pressEsc = () =>
    act(() => {
      settings().dispatchEvent(new Event("cancel", { cancelable: true }));
    });

  it("closing with Esc asks first; Cancel keeps the form, Discard returns to the list", async () => {
    await dirtyForm();
    pressEsc();
    await waitFor(() => expect(confirmDialog().open).toBe(true));
    expect(inConfirm().getByText("Changes not saved")).toBeTruthy();
    click(inConfirm().getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(confirmDialog().open).toBe(false));
    expect(settings().open).toBe(true);
    expect((field("Display name") as HTMLInputElement).value).toBe("Draft");

    pressEsc();
    await waitFor(() => expect(confirmDialog().open).toBe(true));
    click(inConfirm().getByRole("button", { name: "Discard" }));
    // Esc on a model form leaves the list; Settings stays open.
    await waitFor(() => expect(inSettings().getByRole("list", { name: "Saved models" })).toBeTruthy());
    expect(settings().open).toBe(true);
  });

  it("an untouched form returns to the list without a question", async () => {
    await openApp();
    click(inSettings().getByRole("button", { name: /^Add model$/ }));
    await waitFor(() => expect(inSettings().getByLabelText("Display name")).toBeTruthy());
    pressEsc();
    await waitFor(() => expect(inSettings().getByRole("list", { name: "Saved models" })).toBeTruthy());
    expect(confirmDialog()?.open ?? false).toBe(false);
    expect(settings().open).toBe(true);
  });

  it("switching tab and the form's Cancel ask too", async () => {
    await dirtyForm();
    click(inSettings().getByRole("tab", { name: "Data" }));
    await waitFor(() => expect(confirmDialog().open).toBe(true));
    click(inConfirm().getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(confirmDialog().open).toBe(false));
    expect(inSettings().getByRole("tab", { name: "Models", selected: true })).toBeTruthy();

    click(inSettings().getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(confirmDialog().open).toBe(true));
    click(inConfirm().getByRole("button", { name: "Discard" }));
    await waitFor(() => expect(inSettings().getByRole("list", { name: "Saved models" })).toBeTruthy());
  });
});

describe("Data tab", () => {
  const blobs: Blob[] = [];
  beforeEach(() => {
    blobs.length = 0;
    vi.stubGlobal(
      "URL",
      Object.assign(URL, {
        createObjectURL: (blob: Blob) => (blobs.push(blob), "blob:test"),
        revokeObjectURL: () => {},
      }),
    );
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const file = (text: string, name = "models.json") => new File([text], name, { type: "application/json" });
  const pick = (testId: string, selected: File) => {
    const input = settings().querySelector(`[data-testid="${testId}"]`) as HTMLInputElement;
    fireEvent.change(input, { target: { files: [selected] } });
  };
  const modelsFile = (models: unknown[], extra: Record<string, unknown> = {}) =>
    JSON.stringify({
      format: "agent-council/models",
      version: 1,
      exportedAt: "2026-11-27T00:00:00.000Z",
      includesKeys: false,
      models,
      ...extra,
    });

  it("Data help describes catalog export and reset without visitor keys", async () => {
    await openApp();
    click(inSettings().getByRole("tab", { name: "Data" }));
    expect(inSettings().getByText(/catalog picks|Zibby holds those/i)).toBeTruthy();
    expect(inSettings().getByText(/Zibby credits and account keys are untouched/i)).toBeTruthy();
    expect(inSettings().queryByText(/you enter them again after importing/i)).toBeNull();
    expect(inSettings().queryByText(/preferences and keys/i)).toBeNull();
  });

  it("exports the models without any key, and imports with a summary that counts duplicates", async () => {
    await openApp();
    click(inSettings().getByRole("tab", { name: "Data" }));
    click(inSettings().getByRole("button", { name: "Export" }));
    expect(await screen.findByText(`${ZIBBY_TEXT_MODELS.length} models exported. The file holds no keys.`)).toBeTruthy();
    expect(blobs).toHaveLength(1);
    const text = await blobs[0]!.text();
    expect(text).toContain('"includesKeys": false');
    expect(text).not.toContain("sk-test");

    pick("data-import-input", file(text));
    expect((await inSettings().findByText(/0 added, \d+ already there/)).closest('[role="status"]')).toBeTruthy();
    pick(
      "data-import-input",
      file(
        modelsFile([
          { label: "Extra Seat", provider: "openai", model: "extra-unique-zibby" },
          { nope: 1 },
        ]),
      ),
    );
    expect(await inSettings().findByText(/1 added, .*skipped as invalid/)).toBeTruthy();
    click(inSettings().getByRole("tab", { name: "Models" }));
    await waitFor(() => expect(rows()).toHaveLength(ZIBBY_TEXT_MODELS.length + 1));
    expect(inSettings().getByText("Extra Seat")).toBeTruthy();
  });

  it("refuses a file that carries a key, one that is not ours, and one over the limit", async () => {
    await openApp();
    click(inSettings().getByRole("tab", { name: "Data" }));
    pick("data-import-input", file(modelsFile([{ label: "x", provider: "openai", model: "m", apiKey: "sk-test-0000" }])));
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
    pick("models-import-input", file(modelsFile([{ label: "Imported Mini", provider: "openai", model: "imported-unique-zibby" }])));
    expect(await screen.findByText("1 added")).toBeTruthy();
    await waitFor(() => expect(inSettings().getByText("Imported Mini")).toBeTruthy());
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

  it("resets everything only after RESET is typed, then re-seeds the catalog", async () => {
    await openApp();
    click(inSettings().getByRole("button", { name: /^Add model$/ }));
    change(field("Display name"), "Extra");
    click(inSettings().getByRole("button", { name: "Save" }));
    await waitFor(() => expect(inSettings().getByText("Extra")).toBeTruthy());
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
    const store = await openSessionStore();
    expect(await store.listModels()).toHaveLength(ZIBBY_TEXT_MODELS.length);
    store.close();
    expect(JSON.parse(localStorage.getItem("agent-council:prefs") ?? "{}")).toMatchObject({
      theme: "system",
      motion: "system",
      shortcuts: true,
    });
  });
});

describe("About tab", () => {
  const home = () => document.querySelector("main")?.getAttribute("data-home") ?? null;
  const appScreen = () => document.querySelector(".app")?.getAttribute("data-screen") ?? null;

  it("says what the app is, shows the version and starts the demo", async () => {
    await openApp();
    click(inSettings().getByRole("tab", { name: "About" }));
    expect(inSettings().getByText(/No backend of our own and no analytics/i)).toBeTruthy();
    expect(inSettings().getByText(/Zibby holds the model keys/i)).toBeTruthy();
    click(inSettings().getByRole("button", { name: "Watch the demo" }));
    await waitFor(() => expect(settings().open).toBe(false));
  });

  it("goes home from a replay and plays one pass of the demo", async () => {
    await openApp();
    click(inSettings().getByRole("button", { name: "Close settings" }));
    await waitFor(() => expect(settings().open).toBe(false));
    click(screen.getByRole("button", { name: "History" }));
    click(await screen.findByRole("button", { name: /Sample record/ }));
    await waitFor(() => expect(appScreen()).toBe("replay"));
    await waitFor(() => expect(location.hash).toBe(""));
    click(screen.getByRole("button", { name: "Settings" }));
    await waitFor(() => expect(settings().open).toBe(true));
    click(await inSettings().findByRole("tab", { name: "About" }));
    click(await inSettings().findByRole("button", { name: "Watch the demo" }));
    await waitFor(() => expect(settings().open).toBe(false));
    expect(appScreen()).toBe("setup");
    expect(home()).toBe("ambient-once");
  });
});

describe("top bar", () => {
  it("shows a Credits control", async () => {
    history.replaceState(null, "", "/");
    render(<App />);
    expect(await screen.findByRole("button", { name: "Credits" })).toBeTruthy();
  });
});
