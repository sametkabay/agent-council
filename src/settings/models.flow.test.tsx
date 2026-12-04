// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ZIBBY_TEXT_MODELS } from "@/providers-http/zibbyModels";
import { installDialogPolyfill, installMatchMedia } from "@/testing/domHelpers";
import App from "@/App";

vi.mock("@/hall/CouncilHall", () => ({ CouncilHall: () => <div data-testid="hall" /> }));

const settings = () => document.querySelector("dialog.settings") as HTMLDialogElement;
const inSettings = () => within(settings());
const click = (element: HTMLElement) => fireEvent.click(element);
const change = (element: HTMLElement, value: string) => fireEvent.change(element, { target: { value } });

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

describe("Models tab on the Zibby line", () => {
  it("seeds the catalog with no visitor key chips", async () => {
    await openApp();
    const rows = inSettings().getAllByRole("listitem").filter((li) => li.classList.contains("model-row"));
    expect(rows.length).toBe(ZIBBY_TEXT_MODELS.length);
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

  it("About explains Zibby credits", async () => {
    await openApp();
    click(inSettings().getByRole("tab", { name: "About" }));
    expect(inSettings().getByText(/Zibby holds the model keys/i)).toBeTruthy();
    expect(inSettings().getByTestId("app-version").textContent).toMatch(/^Version \d+\.\d+\.\d+/);
  });

  it("Data tab has no Forget-all-keys control", async () => {
    await openApp();
    click(inSettings().getByRole("tab", { name: "Data" }));
    expect(inSettings().queryByRole("button", { name: "Forget all keys" })).toBeNull();
    expect(inSettings().getByTestId("remembered-count").textContent).toMatch(/0/);
  });
});

describe("top bar", () => {
  it("shows a Credits control", async () => {
    history.replaceState(null, "", "/");
    render(<App />);
    expect(await screen.findByRole("button", { name: "Credits" })).toBeTruthy();
  });
});
