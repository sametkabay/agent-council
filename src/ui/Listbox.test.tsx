// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Listbox, type ListboxOption } from "./Listbox.tsx";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const options: ListboxOption[] = [
  { value: "gpt", label: "GPT" },
  { value: "claude", label: "Claude", description: "by Anthropic" },
  { value: "gone", label: "Gone", disabled: true },
  { value: "gemini", label: "Gemini" },
];

function Harness({ start = null as string | null, onChange = () => {} }) {
  const [value, setValue] = useState<string | null>(start);
  return (
    <Listbox
      value={value}
      onChange={(next) => {
        setValue(next);
        onChange();
      }}
      options={options}
      label="Model"
      placeholder="Pick one"
    />
  );
}

const trigger = () => screen.getByRole("combobox", { name: "Model" });
const press = (key: string, init: KeyboardEventInit = {}) => fireEvent.keyDown(trigger(), { key, ...init });
const active = () => trigger().getAttribute("aria-activedescendant");
const label = (id: string | null) => document.getElementById(id ?? "")?.textContent;

describe("Listbox", () => {
  it("stays open when a scroll event arrives after the press but the trigger did not move (AGE-94)", () => {
    let top = 200;
    const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(() => new DOMRect(0, top, 160, 32));
    render(<Harness />);
    fireEvent.click(trigger());
    fireEvent.scroll(window);
    expect(trigger().getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("listbox", { name: "Model" })).toBeTruthy();
    top = 120;
    fireEvent.scroll(window);
    expect(trigger().getAttribute("aria-expanded")).toBe("false");
    expect(rect).toHaveBeenCalled();
  });

  it("a press gives the trigger the focus (Safari does not), and the list is drawn outside the form", () => {
    render(
      <form className="glass">
        <Harness />
      </form>,
    );
    expect(document.activeElement).not.toBe(trigger());
    fireEvent.click(trigger());
    expect(document.activeElement).toBe(trigger());
    // A glass surface (`backdrop-filter`) would be the containing block of a fixed panel inside it.
    const panel = screen.getByRole("listbox", { name: "Model" }).closest(".floating");
    expect(panel?.parentElement).toBe(document.body);
  });

  it("shows the placeholder, then the chosen label", () => {
    render(<Harness />);
    expect(trigger().textContent).toBe("Pick one");
    expect(trigger().getAttribute("aria-expanded")).toBe("false");
    expect(trigger().getAttribute("aria-haspopup")).toBe("listbox");
  });

  it("opens with the arrow, names the highlighted row and keeps focus on the trigger", () => {
    render(<Harness />);
    trigger().focus();
    press("ArrowDown");
    expect(trigger().getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("listbox", { name: "Model" })).toBeTruthy();
    expect(screen.getAllByRole("option").length).toBe(4);
    expect(label(active())).toContain("GPT");
    expect(document.activeElement).toBe(trigger());
    expect(trigger().getAttribute("aria-controls")).toBe(screen.getByRole("listbox").id);
  });

  it("moves with the arrows, skips the disabled row, and stays at the ends", () => {
    render(<Harness />);
    press("Enter");
    press("ArrowDown");
    expect(label(active())).toContain("Claude");
    press("ArrowDown");
    expect(label(active())).toContain("Gemini");
    press("ArrowDown");
    expect(label(active())).toContain("Gemini");
    press("Home");
    expect(label(active())).toContain("GPT");
    press("End");
    expect(label(active())).toContain("Gemini");
    press("ArrowUp");
    expect(label(active())).toContain("Claude");
  });

  it("Enter and Space choose the highlighted row and close", () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    press("ArrowDown");
    press("ArrowDown");
    press("Enter");
    expect(trigger().textContent).toBe("Claude");
    expect(trigger().getAttribute("aria-expanded")).toBe("false");
    press(" ");
    press("End");
    press(" ");
    expect(trigger().textContent).toBe("Gemini");
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it("opens on the selected row", () => {
    render(<Harness start="gemini" />);
    press("ArrowDown");
    expect(label(active())).toContain("Gemini");
    const selected = screen.getByRole("option", { selected: true });
    expect(selected.textContent).toContain("Gemini");
  });

  it("Esc closes without choosing", () => {
    render(<Harness start="gpt" />);
    press("ArrowDown");
    press("ArrowDown");
    press("Escape");
    expect(trigger().getAttribute("aria-expanded")).toBe("false");
    expect(trigger().textContent).toBe("GPT");
  });

  it("Tab accepts the highlighted row and lets focus move on", () => {
    render(<Harness />);
    press("ArrowDown");
    press("ArrowDown");
    press("Tab");
    expect(trigger().textContent).toBe("Claude");
    expect(trigger().getAttribute("aria-expanded")).toBe("false");
  });

  it("Alt+ArrowUp accepts and closes", () => {
    render(<Harness />);
    press("ArrowDown");
    press("ArrowDown");
    press("ArrowUp", { altKey: true });
    expect(trigger().textContent).toBe("Claude");
  });

  it("jumps by letter, opening the list when closed", () => {
    vi.useFakeTimers();
    render(<Harness />);
    press("g");
    expect(trigger().getAttribute("aria-expanded")).toBe("true");
    expect(label(active())).toContain("GPT");
    press("g");
    expect(label(active())).toContain("Gemini");
    press("Escape");
    vi.advanceTimersByTime(600);
    press("c");
    expect(label(active())).toContain("Claude");
    press("Enter");
    expect(trigger().textContent).toBe("Claude");
    vi.useRealTimers();
  });

  it("a click on a row chooses it and a click on a disabled row does not", () => {
    render(<Harness />);
    fireEvent.click(trigger());
    fireEvent.click(screen.getByRole("option", { name: /Gone/ }));
    expect(trigger().textContent).toBe("Pick one");
    fireEvent.mouseMove(screen.getByRole("option", { name: /Gone/ }));
    fireEvent.mouseMove(screen.getByRole("option", { name: /Gemini/ }));
    fireEvent.click(screen.getByRole("option", { name: /Gemini/ }));
    expect(trigger().textContent).toBe("Gemini");
  });

  it("a click on the trigger toggles it", () => {
    render(<Harness />);
    fireEvent.click(trigger());
    expect(trigger().getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(trigger());
    expect(trigger().getAttribute("aria-expanded")).toBe("false");
  });

  it("a press outside closes it", () => {
    render(
      <>
        <Harness />
        <p>outside</p>
      </>,
    );
    fireEvent.click(trigger());
    fireEvent.pointerDown(screen.getByText("outside"));
    expect(trigger().getAttribute("aria-expanded")).toBe("false");
  });

  it("shows the option description", () => {
    render(<Harness />);
    fireEvent.click(trigger());
    expect(screen.getByText("by Anthropic")).toBeTruthy();
  });

  it("while loading it shows a busy list instead of options", () => {
    render(<Listbox value={null} onChange={() => {}} options={[]} label="Model" loading />);
    fireEvent.click(trigger());
    const list = screen.getByRole("listbox", { name: "Model" });
    expect(list.getAttribute("aria-busy")).toBe("true");
    expect(screen.queryAllByRole("option").length).toBe(0);
  });

  it("a disabled select cannot be opened", () => {
    render(<Listbox value={null} onChange={() => {}} options={options} label="Model" disabled />);
    fireEvent.keyDown(trigger(), { key: "ArrowDown" });
    expect(trigger().getAttribute("aria-expanded")).toBe("false");
  });

  it("can be named by a visible label and flagged invalid", () => {
    render(
      <>
        <span id="lbl">Visible label</span>
        <Listbox value={null} onChange={() => {}} options={options} label="Model" labelledBy="lbl" invalid />
      </>,
    );
    const box = screen.getByRole("combobox", { name: "Visible label" });
    expect(box.getAttribute("aria-invalid")).toBe("true");
  });
});
