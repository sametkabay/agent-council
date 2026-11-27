// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Combobox, type ComboboxStatus } from "./Combobox.tsx";

afterEach(cleanup);

function Harness({ options, status, onEscape }: { options: string[]; status?: ComboboxStatus; onEscape?: () => void }) {
  const [value, setValue] = useState("");
  return (
    <div onKeyDown={(event) => event.key === "Escape" && onEscape?.()}>
      <Combobox label="Model" value={value} onChange={setValue} options={options} listLabel="Found" {...(status ? { status } : {})} />
    </div>
  );
}

const input = () => screen.getByRole("combobox", { name: "Model" }) as HTMLInputElement;
const press = (key: string) => fireEvent.keyDown(input(), { key });

describe("Combobox", () => {
  it("takes any text, even with no list", () => {
    render(<Harness options={[]} />);
    fireEvent.change(input(), { target: { value: "anything" } });
    expect(input().value).toBe("anything");
    press("ArrowDown");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(input().getAttribute("aria-expanded")).toBe("false");
  });

  it("↓ opens the whole list, moves, Enter takes the highlighted row", () => {
    render(<Harness options={["alpha", "beta", "gamma"]} />);
    press("ArrowDown");
    const list = screen.getByRole("listbox", { name: "Found" });
    expect(within(list).getAllByRole("option")).toHaveLength(3);
    expect(input().getAttribute("aria-activedescendant")).toBe(within(list).getAllByRole("option")[0]!.id);
    press("ArrowDown");
    press("ArrowDown");
    press("ArrowDown");
    expect(within(list).getAllByRole("option")[2]!.className).toContain("select__option--active");
    press("ArrowUp");
    press("Enter");
    expect(input().value).toBe("beta");
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("typing narrows the list; a click on a row takes it", () => {
    render(<Harness options={["alpha", "beta", "gamma"]} />);
    fireEvent.change(input(), { target: { value: "ta" } });
    const list = screen.getByRole("listbox");
    expect(within(list).getAllByRole("option").map((o) => o.textContent)).toEqual(["beta"]);
    fireEvent.mouseDown(within(list).getByRole("option", { name: "beta" }));
    fireEvent.click(within(list).getByRole("option", { name: "beta" }));
    expect(input().value).toBe("beta");
  });

  it("Esc closes the list and stays inside; a second Esc is left to the dialog", () => {
    const outer = vi.fn();
    render(<Harness options={["alpha"]} onEscape={outer} />);
    press("ArrowDown");
    press("Escape");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(outer).not.toHaveBeenCalled();
    press("Escape");
    expect(outer).toHaveBeenCalledTimes(1);
  });

  it("Tab and blur close it; modified keys are ignored", () => {
    render(<Harness options={["alpha"]} />);
    press("ArrowDown");
    press("Tab");
    expect(screen.queryByRole("listbox")).toBeNull();
    fireEvent.click(input());
    expect(screen.getByRole("listbox")).toBeTruthy();
    fireEvent.blur(input());
    expect(screen.queryByRole("listbox")).toBeNull();
    fireEvent.keyDown(input(), { key: "ArrowDown", ctrlKey: true });
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("shows a loading or error line next to the list, and keeps typing working", () => {
    const { rerender } = render(<Harness options={[]} status={{ kind: "loading", text: "Fetching…" }} />);
    fireEvent.change(input(), { target: { value: "al" } });
    expect(input().value).toBe("al");
    rerender(<Harness options={["alpha"]} status={{ kind: "error", text: "Could not load" }} />);
    fireEvent.click(input());
    expect(screen.getByText("Could not load")).toBeTruthy();
    expect(screen.getByRole("option", { name: "alpha" })).toBeTruthy();
  });
});
