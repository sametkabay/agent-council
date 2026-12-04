// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { translate } from "@/i18n";
import { TopBar } from "./TopBar.tsx";

afterEach(cleanup);

const t = (key: Parameters<typeof translate>[1]) => translate("en", key);

function bar(busy: boolean) {
  const handlers = { onHome: vi.fn(), onNew: vi.fn(), onHistory: vi.fn(), onSettings: vi.fn() };
  render(<TopBar t={t} locale="en" busy={busy} {...handlers} />);
  return handlers;
}

describe("TopBar", () => {
  it("routes each button to its handler", () => {
    const h = bar(false);
    fireEvent.click(screen.getByRole("button", { name: "Agent Council, home" }));
    fireEvent.click(screen.getByRole("button", { name: "History" }));
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    fireEvent.click(screen.getByRole("button", { name: "New session" }));
    expect(h.onHome).toHaveBeenCalledTimes(1);
    expect(h.onHistory).toHaveBeenCalledTimes(1);
    expect(h.onSettings).toHaveBeenCalledTimes(1);
    expect(h.onNew).toHaveBeenCalledTimes(1);
  });

  it("advertises the settings shortcut to assistive tech", () => {
    bar(false);
    expect(screen.getByRole("button", { name: "Settings" }).getAttribute("aria-keyshortcuts")).toBe("Control+, Meta+,");
  });

  it("while a session runs, History and New session wait; Settings stays", () => {
    const h = bar(true);
    expect((screen.getByRole("button", { name: "History" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "New session" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect(h.onSettings).toHaveBeenCalledTimes(1);
    expect(h.onNew).not.toHaveBeenCalled();
  });
});

describe("TopBar without a model", () => {
  it("makes New session secondary (one primary action on the demo), and it still opens the way to Models", () => {
    const handlers = { onHome: vi.fn(), onNew: vi.fn(), onHistory: vi.fn(), onSettings: vi.fn() };
    render(<TopBar t={t} locale="en" busy={false} needsModel {...handlers} />);
    const button = screen.getByRole("button", { name: "New session" });
    expect(button.className).toContain("btn--secondary");
    expect(button.className).not.toContain("btn--primary");
    expect(button.getAttribute("aria-disabled")).toBeNull();
    expect((button as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(button);
    expect(handlers.onNew).toHaveBeenCalledTimes(1);
  });

  it("glows once after the first model, and not otherwise", () => {
    const handlers = { onHome: vi.fn(), onNew: vi.fn(), onHistory: vi.fn(), onSettings: vi.fn() };
    const { rerender } = render(<TopBar t={t} locale="en" busy={false} {...handlers} />);
    expect(screen.getByRole("button", { name: "New session" }).getAttribute("data-halo")).toBeNull();
    rerender(<TopBar t={t} locale="en" busy={false} halo {...handlers} />);
    expect(screen.getByRole("button", { name: "New session" }).getAttribute("data-halo")).toBe("true");
  });
});
