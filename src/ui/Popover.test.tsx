// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Button } from "./Button.tsx";
import { Popover } from "./Popover.tsx";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function Harness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Popover open={open} onOpenChange={setOpen} label="How it works" trigger={<Button>Help</Button>}>
        <p>Three steps</p>
        <button>Inside</button>
      </Popover>
      <p>outside</p>
    </>
  );
}

const trigger = () => screen.getByRole("button", { name: "Help" });

describe("Popover", () => {
  it("is closed and describes its trigger", () => {
    render(<Harness />);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(trigger().getAttribute("aria-expanded")).toBe("false");
    expect(trigger().getAttribute("aria-haspopup")).toBe("dialog");
  });

  it("opens on click, names itself, takes focus and is controlled by the trigger", () => {
    render(<Harness />);
    fireEvent.click(trigger());
    const panel = screen.getByRole("dialog", { name: "How it works" });
    expect(panel.textContent).toContain("Three steps");
    expect(trigger().getAttribute("aria-expanded")).toBe("true");
    expect(trigger().getAttribute("aria-controls")).toBe(panel.id);
    expect(document.activeElement).toBe(panel);
    fireEvent.click(trigger());
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("Esc closes it and gives the focus back to the trigger", () => {
    render(<Harness />);
    fireEvent.click(trigger());
    fireEvent.keyDown(screen.getByRole("button", { name: "Inside" }), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger());
  });

  it("Tab from the last element and Shift+Tab from the panel close it and give the focus back to the trigger", () => {
    render(<Harness />);
    fireEvent.click(trigger());
    const inside = screen.getByRole("button", { name: "Inside" });
    // Tab inside the panel is the browser's: nothing closes while the focus can still move on.
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Tab" });
    expect(screen.queryByRole("dialog")).not.toBeNull();
    inside.focus();
    fireEvent.keyDown(inside, { key: "Tab" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger());

    fireEvent.click(trigger());
    expect(document.activeElement).toBe(screen.getByRole("dialog"));
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Tab", shiftKey: true });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger());
  });

  it("takes the focus only once the panel is placed and visible, on the element marked for it", () => {
    const seen: string[] = [];
    const original = HTMLElement.prototype.focus;
    vi.spyOn(HTMLElement.prototype, "focus").mockImplementation(function (this: HTMLElement, options) {
      seen.push(`${this.getAttribute("aria-label")}:${this.closest<HTMLElement>(".floating")?.style.visibility}`);
      original.call(this, options);
    });
    function Marked() {
      const [open, setOpen] = useState(false);
      return (
        <Popover open={open} onOpenChange={setOpen} label="Marked" trigger={<Button>Go</Button>}>
          <input aria-label="Field" data-autofocus="" />
        </Popover>
      );
    }
    render(<Marked />);
    fireEvent.click(screen.getByRole("button", { name: "Go" }));
    expect(document.activeElement).toBe(screen.getByLabelText("Field"));
    expect(seen).toEqual(["Field:visible"]);
  });

  it("a press outside closes it without moving focus", () => {
    render(<Harness />);
    fireEvent.click(trigger());
    fireEvent.pointerDown(screen.getByText("outside"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).not.toBe(trigger());
  });

  it("a press inside does not close it", () => {
    render(<Harness />);
    fireEvent.click(trigger());
    fireEvent.pointerDown(screen.getByText("Three steps"));
    expect(screen.queryByRole("dialog")).not.toBeNull();
  });

  it("closes when the page scrolls behind it or the window resizes, but not when its own content scrolls", () => {
    let top = 100;
    const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(() => new DOMRect(0, top, 80, 32));
    render(<Harness />);
    fireEvent.click(trigger());
    fireEvent.scroll(screen.getByRole("dialog"));
    expect(screen.queryByRole("dialog")).not.toBeNull();
    // AGE-94: a scroll event that leaves the trigger where it was (a late event, scroll anchoring) keeps it open.
    fireEvent.scroll(document);
    expect(screen.queryByRole("dialog")).not.toBeNull();
    top = 60;
    fireEvent.scroll(document);
    expect(screen.queryByRole("dialog")).toBeNull();
    // The resize check below needs the real rectangles; `afterEach` restores the spy for the tests after this one.
    rect.mockRestore();
    fireEvent.click(trigger());
    fireEvent(window, new Event("resize"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
