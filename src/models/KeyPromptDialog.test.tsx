// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { translate, type MessageKey } from "@/i18n";
import { installDialogPolyfill } from "@/testing/domHelpers";
import { memoryStorage } from "@/testing/memoryStorage";
import { KeyVault } from "@/vault/keyVault";
import { KeyPromptDialog } from "./KeyPromptDialog";
import { createModelEntry } from "./types";

const t = (key: MessageKey, vars?: Record<string, string | number>) => translate("en", key, vars);
const models = [
  createModelEntry({ label: "GPT x", provider: "openai", model: "gpt-x" }, { now: 1 }),
  createModelEntry({ label: "GPT y", provider: "openai", model: "gpt-y" }, { now: 2 }),
];

beforeEach(installDialogPolyfill);
afterEach(cleanup);

function setup(open = true) {
  const session = memoryStorage();
  const local = memoryStorage();
  const vault = new KeyVault(session, local);
  const onSaved = vi.fn();
  const onClose = vi.fn();
  render(
    <KeyPromptDialog t={t} open={open} provider="openai" keyRef="openai" models={models} vault={vault} onSaved={onSaved} onClose={onClose} />,
  );
  return { session, local, vault, onSaved, onClose };
}

describe("KeyPromptDialog", () => {
  it("names the provider and the models the key serves", () => {
    setup();
    expect(screen.getByText("OpenAI")).toBeTruthy();
    expect(screen.getByText("This key will be used by: GPT x, GPT y")).toBeTruthy();
  });

  it("renders no form while closed", () => {
    setup(false);
    expect(screen.queryByLabelText("API key")).toBeNull();
  });

  it("an empty key is refused in words, and nothing is stored", () => {
    const { onSaved, session } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByText("Enter the API key.")).toBeTruthy();
    expect(onSaved).not.toHaveBeenCalled();
    expect(session.dump()).toBe("[]");
    fireEvent.change(screen.getByLabelText("API key"), { target: { value: "sk-test-0000" } });
    expect(screen.queryByText("Enter the API key.")).toBeNull();
  });

  it("saves into this tab by default, and on this device only when asked", () => {
    const first = setup();
    fireEvent.change(screen.getByLabelText("API key"), { target: { value: "sk-test-0000" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(first.onSaved).toHaveBeenCalledTimes(1);
    expect(first.session.dump()).toContain("sk-test-0000");
    expect(first.local.dump()).toBe("[]");
    cleanup();

    const second = setup();
    fireEvent.change(screen.getByLabelText("API key"), { target: { value: "sk-test-0000" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Remember on this device" }));
    expect(screen.getByText(/Stored as plain text/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(second.local.dump()).toContain("sk-test-0000");
  });
});
