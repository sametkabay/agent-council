// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ActionMenu } from "./ActionMenu.tsx";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("ActionMenu", () => {
  it("opens from its ⋯, runs the chosen action once and closes", () => {
    const onEdit = vi.fn();
    render(<ActionMenu label="More actions for gpt-x" items={[{ label: "Edit", ariaLabel: "Edit gpt-x", onSelect: onEdit }]} />);
    const trigger = screen.getByRole("button", { name: "More actions for gpt-x" });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(trigger);
    expect(screen.getByRole("dialog", { name: "More actions for gpt-x" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Edit gpt-x" }));
    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("gives the focus back to its trigger once an action is chosen (N1)", () => {
    let focusedAtSelect: Element | null = null;
    render(<ActionMenu label="More actions" items={[{ label: "Export", onSelect: () => (focusedAtSelect = document.activeElement) }]} />);
    const trigger = screen.getByRole("button", { name: "More actions" });
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    expect(document.activeElement).toBe(trigger);
    expect(focusedAtSelect).toBe(trigger);
  });

  it("a labelled trigger gets the focus back too", () => {
    render(<ActionMenu label="Seat shortcuts" text="Seat shortcuts" items={[{ label: "Clear", onSelect: () => {} }]} />);
    const trigger = screen.getByRole("button", { name: "Seat shortcuts" });
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(document.activeElement).toBe(trigger);
  });

  it("a labelled trigger shows its text with a chevron; a disabled item says why and does nothing", () => {
    const onCopy = vi.fn();
    render(<ActionMenu label="Seat shortcuts" text="Seat shortcuts" items={[{ label: "Duplicate", hint: "The library is full.", disabled: true, onSelect: onCopy }]} />);
    const trigger = screen.getByRole("button", { name: "Seat shortcuts" });
    expect(trigger.textContent).toBe("Seat shortcuts");
    expect(trigger.getAttribute("aria-label")).toBeNull();
    fireEvent.click(trigger);
    const item = screen.getByRole("button", { name: "Duplicate. The library is full." });
    expect(item.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(item);
    expect(onCopy).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: "Seat shortcuts" })).toBeTruthy();
  });
});
