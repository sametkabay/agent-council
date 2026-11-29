// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { translate, type MessageKey } from "@/i18n";
import { createModelEntry, type ModelDraft } from "@/models/types";
import { ModelRow } from "./ModelRow.tsx";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const t = (key: MessageKey, vars?: Record<string, string | number>) => translate("en", key, vars);

function row(draft: ModelDraft, handlers: Partial<Record<"onTest" | "onEdit" | "onDuplicate" | "onDelete", () => void>> = {}) {
  const entry = createModelEntry(draft, { now: 1000 });
  render(
    <ul>
      <ModelRow
        entry={entry}
        keyState="missing"
        testing={false}
        locale="en"
        t={t}
        now={2000}
        canDuplicate
        onTest={handlers.onTest ?? vi.fn()}
        onEdit={handlers.onEdit ?? vi.fn()}
        onDuplicate={handlers.onDuplicate ?? vi.fn()}
        onDelete={handlers.onDelete ?? vi.fn()}
        onFixKey={vi.fn()}
      />
    </ul>,
  );
  return screen.getByRole("listitem");
}

describe("ModelRow (ui-ux-v3 §4.9, B25)", () => {
  it("reads in two lines and writes the model id once: in the title when the name is the id", () => {
    const item = row({ label: "gpt-x", provider: "openai", model: "gpt-x" });
    expect(item.querySelector(".model-row__title")?.textContent).toBe("gpt-x");
    expect(item.querySelector(".model-row__meta")?.textContent).toBe("OpenAI");
    expect(item.querySelector("code")).toBeNull();
  });

  it("a display name keeps the id on line two, in mono; a long name is shortened in the middle and kept whole in its title", () => {
    const named = row({ label: "Fast drafts", provider: "openai", model: "gpt-x" });
    expect(named.querySelector("code.model-row__id")?.textContent).toBe("gpt-x");
    cleanup();
    const long = "evren/qwen3.8-flash-next-preview-2026-instruct-long-name";
    const item = row({ label: long, provider: "openai", model: long });
    const title = item.querySelector(".model-row__title") as HTMLElement;
    expect(title.textContent).toContain("…");
    expect(title.textContent!.length).toBeLessThanOrEqual(46);
    expect(title.getAttribute("title")).toBe(long);
    expect(item.querySelector("code.model-row__id")?.textContent).toBe(long);
  });

  it("Test is the one visible action; Edit, Duplicate and Delete wait behind ⋯", () => {
    const onTest = vi.fn();
    const onDelete = vi.fn();
    const item = row({ label: "gpt-x", provider: "openai", model: "gpt-x" }, { onTest, onDelete });
    const test = within(item).getByRole("button", { name: "Test gpt-x" });
    expect(test.textContent).toBe("Test");
    fireEvent.click(test);
    expect(onTest).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Edit gpt-x" })).toBeNull();
    fireEvent.click(within(item).getByRole("button", { name: "More actions for gpt-x" }));
    expect(screen.getByRole("button", { name: "Edit gpt-x" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Duplicate gpt-x" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Delete gpt-x" }));
    expect(onDelete).toHaveBeenCalledTimes(1);
  });
});
