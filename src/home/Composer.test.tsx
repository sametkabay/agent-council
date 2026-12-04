// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createInitialSetup, validateSetup, withReferee, withSeat, type SetupDraft } from "@/hall/setup";
import { createModelEntry, type ModelEntry } from "@/models/types";
import { installDialogPolyfill } from "@/testing/domHelpers";
import { memoryStorage } from "@/testing/memoryStorage";
import { KeyVault } from "@/vault/keyVault";
import { Composer } from "./Composer";

beforeEach(installDialogPolyfill);
afterEach(cleanup);

const gpt = createModelEntry({ label: "GPT x", provider: "openai", model: "gpt-x" }, { now: 1, id: "m-gpt1" });
const claude = createModelEntry({ label: "Claude y", provider: "anthropic", model: "claude-y" }, { now: 2, id: "m-cla1" });
const local = createModelEntry({ label: "Local", provider: "ollama", model: "llama" }, { now: 3, id: "m-loc1" });

interface Options {
  models?: readonly ModelEntry[];
  draft?: SetupDraft;
  question?: string;
  keys?: boolean;
  restored?: { seats: boolean; referee: boolean };
  locale?: "en" | "tr";
}

function setup(options: Options = {}) {
  const vault = new KeyVault(memoryStorage(), memoryStorage());
  if (options.keys !== false) {
    vault.set("openai", "sk-test-0000", false);
    vault.set("anthropic", "sk-test-0000", false);
  }
  const onStart = vi.fn();
  const onAddModel = vi.fn();
  const onEnterKey = vi.fn();
  const onTestModel = vi.fn();
  const seen: { draft: SetupDraft; question: string } = { draft: options.draft ?? createInitialSetup(), question: options.question ?? "" };
  const models = options.models ?? [gpt, claude];
  function Harness() {
    const [draft, setDraft] = useState(options.draft ?? createInitialSetup());
    const [question, setQuestion] = useState(options.question ?? "");
    seen.draft = draft;
    seen.question = question;
    return (
      <Composer
        locale={options.locale ?? "en"}
        draft={draft}
        onDraft={setDraft}
        question={question}
        onQuestion={setQuestion}
        models={models}
        vault={vault}
        restored={options.restored ?? { seats: false, referee: false }}
        issues={validateSetup(draft, { question, models, hasKey: (keyRef) => vault.has(keyRef) })}
        onStart={onStart}
        onAddModel={onAddModel}
        onEnterKey={onEnterKey}
        onTestModel={onTestModel}
      />
    );
  }
  render(<Harness />);
  return { vault, onStart, onAddModel, onEnterKey, onTestModel, seen };
}

const form = () => screen.getByRole("form", { name: /ask the council|Kurula/ });
const chip = (seat: number) => document.getElementById(`seat-chip-${seat}`) as HTMLButtonElement;
const start = () => screen.getByRole("button", { name: /Start the council|Kurulu başlat/ });
const summary = () => document.querySelector(".error-summary");

function pick(seat: number, label: string) {
  fireEvent.click(chip(seat));
  fireEvent.click(screen.getByRole("option", { name: new RegExp(label) }));
}

function fillAll() {
  fireEvent.change(document.getElementById("setup-question") as HTMLTextAreaElement, { target: { value: "Which one?" } });
  pick(0, "GPT x");
  pick(1, "Claude y");
  pick(2, "GPT x");
  fireEvent.click(document.getElementById("setup-referee") as HTMLElement);
  fireEvent.click(screen.getByRole("option", { name: /No referee/ }));
}

describe("a fresh composer", () => {
  it("shows no error on load: nothing is red, nothing is announced, the start button is live", () => {
    setup();
    expect(summary()).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.querySelectorAll('[aria-invalid="true"]')).toHaveLength(0);
    expect((start() as HTMLButtonElement).disabled).toBe(false);
  });

  it("has three empty seats and an unchosen referee, and suggests nothing", () => {
    setup();
    expect(form()).toBeTruthy();
    const chips = screen.getAllByRole("button", { name: /^Seat \d Choose…, no model chosen/ });
    expect(chips).toHaveLength(3);
    for (const seat of [0, 1, 2]) expect(chip(seat).getAttribute("data-state")).toBe("empty");
    expect(document.getElementById("setup-referee")?.textContent).toContain("Choose…");
    expect(document.querySelector('[data-unset="true"]')).toBeTruthy();
    expect(screen.queryByText("your last choice")).toBeNull();
  });

  it("there is no field to type a model into: the only text field is the question", () => {
    setup();
    const typed = [...document.querySelectorAll("input, textarea")].filter((field) => (field as HTMLInputElement).type !== "hidden");
    expect(typed.map((field) => field.id)).toEqual(["setup-question"]);
  });

  it("says what a run costs, and how many calls", () => {
    setup();
    expect(screen.getByText(/≈ 12 model calls, billed in Zibby credits\./)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "More agents" }));
    expect(screen.getByText(/≈ 16 model calls/)).toBeTruthy();
  });

  it("an empty library says the council needs a model, and draws no form", () => {
    setup({ models: [] });
    expect(screen.getByText("The council needs at least one model.")).toBeTruthy();
    expect(document.getElementById("setup-question")).toBeNull();
  });
});

describe("errors wait for the first try", () => {
  it("starting a blank composer lists everything missing, moves focus to the list, and starts nothing", () => {
    const { onStart } = setup();
    fireEvent.click(start());
    expect(onStart).not.toHaveBeenCalled();
    const box = summary() as HTMLElement;
    expect(box.getAttribute("role")).toBe("alert");
    expect(document.activeElement).toBe(box);
    const lines = within(box).getAllByRole("link").map((link) => link.textContent);
    expect(lines).toEqual([
      "Write the question.",
      "3 seats have no model yet. Choose one for each.",
      "Choose a referee model, or “No referee”.",
    ]);
    expect(document.getElementById("setup-question")?.getAttribute("aria-invalid")).toBe("true");
  });

  it("each line leads to its field", () => {
    setup();
    fireEvent.click(start());
    const box = summary() as HTMLElement;
    // The empty seats are one line, and it leads to the first of them (ui-ux-v3 §4.2).
    fireEvent.click(within(box).getByRole("link", { name: "3 seats have no model yet. Choose one for each." }));
    expect(document.activeElement).toBe(chip(0));
    fireEvent.click(within(box).getByRole("link", { name: "Write the question." }));
    expect(document.activeElement?.id).toBe("setup-question");
    fireEvent.click(within(box).getByRole("link", { name: /referee/ }));
    expect(document.activeElement?.id).toBe("setup-referee");
  });

  it("one empty seat keeps its own line; two or more are counted on one line that leads to the first", () => {
    setup();
    pick(0, "Claude y");
    fireEvent.click(start());
    expect(within(summary() as HTMLElement).getByRole("link", { name: "2 seats have no model yet. Choose one for each." })).toBeTruthy();
    pick(1, "Claude y");
    const box = summary() as HTMLElement;
    fireEvent.click(within(box).getByRole("link", { name: "Choose a model for seat 3." }));
    expect(document.activeElement).toBe(chip(2));
  });

  it("fixing a field takes its line off the list; fixing everything empties it", () => {
    const { onStart } = setup();
    fireEvent.click(start());
    fillAll();
    expect(summary()).toBeNull();
    fireEvent.click(start());
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it("Ctrl+Enter and ⌘+Enter start from anywhere in the form, and fail the same way", () => {
    const { onStart } = setup();
    const area = document.getElementById("setup-question") as HTMLTextAreaElement;
    fireEvent.keyDown(area, { key: "Enter", ctrlKey: true });
    expect(onStart).not.toHaveBeenCalled();
    expect(summary()).toBeTruthy();
    fillAll();
    fireEvent.keyDown(area, { key: "Enter", ctrlKey: true });
    fireEvent.keyDown(area, { key: "Enter", metaKey: true });
    expect(onStart).toHaveBeenCalledTimes(2);
    // A plain Enter in the question is a new line, not a start.
    fireEvent.keyDown(area, { key: "Enter" });
    expect(onStart).toHaveBeenCalledTimes(2);
  });

  it("a model without a key is a line with 'Enter the key', and starts only after the key is there", () => {
    const { onStart, onEnterKey, vault } = setup({ keys: false });
    fillAll();
    fireEvent.click(start());
    expect(onStart).not.toHaveBeenCalled();
    const box = summary() as HTMLElement;
    const lines = within(box).getAllByRole("listitem");
    expect(lines.map((line) => line.textContent)).toEqual([
      "The OpenAI key is not in this tab.Enter the key",
      "The Anthropic key is not in this tab.Enter the key",
    ]);
    fireEvent.click(within(lines[0]!).getByRole("button", { name: "Enter the key" }));
    expect(onEnterKey).toHaveBeenCalledWith(expect.objectContaining({ code: "key_missing", keyRef: "openai", provider: "openai" }));
    vault.set("openai", "sk-test-0000", false);
    vault.set("anthropic", "sk-test-0000", false);
    // The app re-reads the vault when a key is saved (`keysTick`); here a keystroke does the same.
    fireEvent.change(document.getElementById("setup-question") as HTMLTextAreaElement, { target: { value: "Which one? " } });
    expect(summary()).toBeNull();
    fireEvent.click(start());
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it("a seat whose model was deleted asks for another model", () => {
    const draft = withSeat(createInitialSetup(), 0, "m-gone");
    setup({ draft });
    expect(chip(0).getAttribute("data-state")).toBe("removed");
    expect(chip(0).textContent).toContain("Model removed · choose again");
    fireEvent.click(start());
    expect(within(summary() as HTMLElement).getByText("Seat 1: the model was removed. Choose another.")).toBeTruthy();
  });

  it("speaks Turkish", () => {
    setup({ locale: "tr" });
    fireEvent.click(start());
    expect(within(summary() as HTMLElement).getByText("Soruyu yaz.")).toBeTruthy();
  });
});

describe("seats come from the library", () => {
  it("a chip lists the models, with the provider and the model id, and an 'Add a new model…' row", () => {
    setup();
    fireEvent.click(chip(0));
    const list = screen.getByRole("listbox", { name: "Models for seat 1" });
    const options = within(list).getAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual(["OAGPT xOpenAI · gpt-x", "ANClaude yAnthropic · claude-y", "Add a new model…"]);
    expect(screen.queryByRole("combobox", { name: "Search models" })).toBeNull();
  });

  it("choosing puts the model on the chip and ends 'empty'; the list closes", () => {
    const { seen } = setup();
    pick(1, "Claude y");
    expect(chip(1).textContent).toContain("Claude y");
    expect(chip(1).getAttribute("data-state")).toBe("ready");
    expect(seen.draft.seatModelIds.slice(0, 3)).toEqual([null, "m-cla1", null]);
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("a long model name loses its provider prefix and its middle, never its end; the full name is the title (B23)", () => {
    const long = createModelEntry({ label: "evren/qwen3.8-flash-next-preview-2026", provider: "openai", model: "qwen3.8" }, { now: 4, id: "m-long" });
    setup({ models: [long, claude] });
    fireEvent.click(chip(0));
    const name = document.querySelector(".seat-option__name")!;
    expect(name.textContent).toMatch(/^qwen3\.8-fl.*….*2026$/);
    expect(name.getAttribute("title")).toBe("evren/qwen3.8-flash-next-preview-2026");
    fireEvent.click(screen.getByRole("option", { name: /qwen3\.8-fl/ }));
    const model = chip(0).querySelector(".seat-chip__model")!;
    expect(model.textContent).toMatch(/^qwen3\.8-flash.*….*2026$/);
    expect(model.getAttribute("title")).toBe("evren/qwen3.8-flash-next-preview-2026");
  });

  it("the arrow keys and Enter choose without the mouse", () => {
    const { seen } = setup();
    fireEvent.click(chip(0));
    const list = screen.getByRole("listbox");
    fireEvent.keyDown(list, { key: "ArrowDown" });
    fireEvent.keyDown(list, { key: "Enter" });
    expect(seen.draft.seatModelIds[0]).toBe("m-cla1");
  });

  it("'Add a new model…' hands the seat to Settings", () => {
    const { onAddModel, seen } = setup();
    fireEvent.click(chip(2));
    fireEvent.click(screen.getByRole("option", { name: "Add a new model…" }));
    expect(onAddModel).toHaveBeenCalledWith(2);
    expect(seen.draft.seatModelIds[2]).toBeNull();
  });

  it("on the Zibby line a catalog model is ready without a visitor key", () => {
    setup({ keys: false });
    pick(0, "GPT x");
    expect(chip(0).getAttribute("data-state")).toBe("ready");
    fireEvent.click(chip(1));
    expect(within(screen.getByRole("listbox")).queryByText("Key missing")).toBeNull();
  });

  it("a model that needs no key never says 'key missing'", () => {
    setup({ keys: false, models: [local, gpt] });
    pick(0, "Local");
    expect(chip(0).getAttribute("data-state")).toBe("ready");
  });

  it("a long library gets a search field that narrows the list", () => {
    const many = Array.from({ length: 7 }, (_, index) =>
      createModelEntry({ label: `Model ${index}`, provider: "openai", model: `m${index}` }, { now: 10 + index, id: `m-many${index}` }),
    );
    setup({ models: many });
    fireEvent.click(chip(0));
    const search = screen.getByRole("combobox", { name: "Search models" });
    fireEvent.change(search, { target: { value: "model 5" } });
    expect(within(screen.getByRole("listbox")).getAllByRole("option").map((option) => option.textContent)).toEqual([
      "OAModel 5OpenAI · m5",
      "Add a new model…",
    ]);
    fireEvent.change(search, { target: { value: "zzz" } });
    expect(screen.getByText("No model matches.")).toBeTruthy();
  });

  it("the agent count changes how many chips there are, and keeps what was chosen", () => {
    const { seen } = setup();
    pick(2, "GPT x");
    fireEvent.click(screen.getByRole("button", { name: "Fewer agents" }));
    expect(screen.getAllByRole("button", { name: /^Seat \d / })).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "More agents" }));
    expect(chip(2).textContent).toContain("GPT x");
    expect(seen.draft.agentCount).toBe(3);
  });

  it("the seat menu fills or clears several seats at once, only when asked", () => {
    const { seen } = setup();
    pick(0, "Claude y");
    fireEvent.click(screen.getByRole("button", { name: "Seat shortcuts" }));
    fireEvent.click(screen.getByRole("button", { name: "Same model for all seats" }));
    expect(seen.draft.seatModelIds.slice(0, 3)).toEqual(["m-cla1", "m-cla1", "m-cla1"]);
    expect(screen.getByText("The same model sits in several seats. Different models give more varied answers.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Seat shortcuts" }));
    fireEvent.click(screen.getByRole("button", { name: "Spread the models over the seats" }));
    expect(seen.draft.seatModelIds.slice(0, 3)).toEqual(["m-gpt1", "m-cla1", "m-gpt1"]);
    fireEvent.click(screen.getByRole("button", { name: "Seat shortcuts" }));
    fireEvent.click(screen.getByRole("button", { name: "Clear the seats" }));
    expect(seen.draft.seatModelIds.every((id) => id === null)).toBe(true);
  });

  it("with one model in the library there is a plain link to use it everywhere", () => {
    const { seen } = setup({ models: [gpt] });
    fireEvent.click(screen.getByRole("button", { name: "Use this model for every seat" }));
    expect(seen.draft.seatModelIds.slice(0, 3)).toEqual(["m-gpt1", "m-gpt1", "m-gpt1"]);
    expect(screen.queryByRole("button", { name: "Use this model for every seat" })).toBeNull();
  });
});

describe("rounds and referee", () => {
  it("rounds are 2, 3 or 4", () => {
    const { seen } = setup();
    const group = screen.getByRole("radiogroup", { name: "Rounds" });
    expect(within(group).getAllByRole("radio").map((radio) => radio.textContent)).toEqual(["2", "3", "4"]);
    fireEvent.click(within(group).getByRole("radio", { name: "4" }));
    expect(seen.draft.rounds).toBe(4);
    expect(screen.getByText(/≈ 24 model calls/)).toBeTruthy();
  });

  it("the referee offers 'No referee' first and then every model; choosing lifts the amber state", () => {
    const { seen } = setup();
    fireEvent.click(document.getElementById("setup-referee") as HTMLElement);
    const options = screen.getAllByRole("option").map((option) => option.textContent);
    expect(options[0]).toContain("No referee: a long answer is not shortened");
    expect(options).toHaveLength(3);
    fireEvent.click(screen.getByRole("option", { name: /Claude y/ }));
    expect(seen.draft.referee).toBe("m-cla1");
    expect(document.querySelector('[data-unset="true"]')).toBeNull();
    expect(screen.getByText(/\+ 1 summary call if the winner is long\./)).toBeTruthy();
  });

  it("'your last choice' labels what came back from the last visit, and only until it is changed", () => {
    const draft = withReferee(withSeat(createInitialSetup(), 0, "m-gpt1"), "m-cla1");
    setup({ draft, restored: { seats: true, referee: true } });
    expect(screen.getAllByText("your last choice")).toHaveLength(2);
    expect(document.querySelector('[data-unset="true"]')).toBeNull();
  });

  it("a first visit's unset referee carries no 'last choice' label even when the seats came back", () => {
    const draft = withSeat(createInitialSetup(), 0, "m-gpt1");
    setup({ draft, restored: { seats: true, referee: false } });
    expect(screen.getAllByText("your last choice")).toHaveLength(1);
    expect(document.querySelector('[data-unset="true"]')).toBeTruthy();
  });
});

describe("the question", () => {
  it("is capped at 4000 characters and shows a counter only near the cap", () => {
    setup();
    const area = document.getElementById("setup-question") as HTMLTextAreaElement;
    expect(area.maxLength).toBe(4000);
    expect(screen.queryByText(/\/ 4000/)).toBeNull();
    fireEvent.change(area, { target: { value: "x".repeat(3300) } });
    expect(screen.getByText("3300 / 4000")).toBeTruthy();
  });
});

describe("a model with no passing test (ui-ux-v4 §4.1)", () => {
  const tested = (entry: ModelEntry, ok: boolean): ModelEntry => ({ ...entry, lastTest: { ok, at: 10 } });

  it("says 'Not tested · Test it' under the seats and opens that model's test; the start stays live", () => {
    const { onTestModel } = setup({ models: [tested(gpt, true), claude] });
    pick(0, "GPT x");
    expect(screen.queryByText("Not tested")).toBeNull();
    pick(1, "Claude y");
    expect(screen.getByText("Not tested")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Test it" }));
    expect(onTestModel).toHaveBeenCalledWith("m-cla1");
    expect((start() as HTMLButtonElement).disabled).toBe(false);
  });

  it("says when the last test failed, in Turkish too", () => {
    setup({ models: [tested(gpt, false)], locale: "tr" });
    pick(0, "GPT x");
    expect(screen.getByText("Son test başarısız")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Test et" })).toBeTruthy();
  });

  it("keeps an empty line when every seat's model passed, so the composer does not move", () => {
    setup({ models: [tested(gpt, true)] });
    pick(0, "GPT x");
    const line = document.querySelector(".composer__test");
    expect(line?.getAttribute("data-state")).toBe("none");
    expect(line?.textContent).toBe("");
  });
});
