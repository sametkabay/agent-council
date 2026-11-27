// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { memoryStorage } from "@/testing/memoryStorage";
import { KeyVault } from "@/vault/keyVault";
import { SetupForm } from "./SetupForm.tsx";
import { createInitialSetup, validateSetup } from "./setup.ts";

afterEach(cleanup);

function renderForm() {
  const draft = createInitialSetup();
  const issues = validateSetup(draft, () => false);
  render(
    <SetupForm
      locale="en"
      draft={draft}
      onDraft={vi.fn()}
      question=""
      onQuestion={vi.fn()}
      vault={new KeyVault(memoryStorage(), memoryStorage())}
      issues={issues}
      onKeysChanged={vi.fn()}
      onStart={vi.fn()}
    />,
  );
  return issues;
}

describe("SetupForm validation noise", () => {
  it("shows no list of problems on a form nobody has touched", () => {
    const issues = renderForm();
    expect(issues.length).toBeGreaterThan(0);
    expect(document.querySelector(".issues")).toBeNull();
    // The way forward is still shut: the submit button stays disabled.
    expect((screen.getByRole("button", { name: /start/i }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("shows what is missing once the user changes something", () => {
    const issues = renderForm();
    fireEvent.change(document.querySelector("textarea") as HTMLTextAreaElement, { target: { value: "Should we?" } });
    const items = document.querySelectorAll(".issues li");
    expect(items).toHaveLength(issues.length);
  });
});
