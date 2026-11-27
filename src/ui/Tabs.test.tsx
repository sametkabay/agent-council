// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { Tabs } from "./Tabs.tsx";

afterEach(cleanup);

const tabs = [
  { id: "one", label: "One" },
  { id: "two", label: "Two" },
  { id: "three", label: "Three" },
];

function Harness({ orientation = "horizontal" as "horizontal" | "vertical" }) {
  const [selected, setSelected] = useState("one");
  return (
    <Tabs tabs={tabs} selected={selected} onSelect={setSelected} label="Sections" orientation={orientation}>
      {(id) => <p>Panel {id}</p>}
    </Tabs>
  );
}

function Controlled({ selected }: { selected: string }) {
  return (
    <Tabs tabs={tabs} selected={selected} onSelect={() => {}} label="Sections" orientation="horizontal">
      {(id) => <p>Panel {id}</p>}
    </Tabs>
  );
}

const tab = (name: string) => screen.getByRole("tab", { name });

describe("Tabs", () => {
  it("wires tablist, tabs and panels together", () => {
    render(<Harness orientation="vertical" />);
    const list = screen.getByRole("tablist", { name: "Sections" });
    expect(list.getAttribute("aria-orientation")).toBe("vertical");
    for (const item of tabs) {
      const element = tab(item.label);
      const panel = document.getElementById(element.getAttribute("aria-controls") ?? "");
      expect(panel?.getAttribute("role")).toBe("tabpanel");
      expect(panel?.getAttribute("aria-labelledby")).toBe(element.id);
    }
  });

  it("shows only the selected panel, keeps the others mounted, and has one tab stop", () => {
    render(<Harness />);
    expect(tab("One").getAttribute("aria-selected")).toBe("true");
    expect(tab("One").tabIndex).toBe(0);
    expect(tab("Two").tabIndex).toBe(-1);
    expect(screen.getByRole("tabpanel").textContent).toBe("Panel one");
    expect(document.querySelectorAll('[role="tabpanel"]').length).toBe(3);
    expect(document.querySelectorAll('[role="tabpanel"][hidden]').length).toBe(2);
  });

  it("marks the selected tab as the one to focus when a dialog opens", () => {
    render(<Harness />);
    expect(tab("One").hasAttribute("data-autofocus")).toBe(true);
    expect(tab("Two").hasAttribute("data-autofocus")).toBe(false);
  });

  it("clicking selects", () => {
    render(<Harness />);
    fireEvent.click(tab("Three"));
    expect(screen.getByRole("tabpanel").textContent).toBe("Panel three");
  });

  it("arrow keys move focus and selection, wrap at both ends, and Home/End jump", () => {
    render(<Harness />);
    tab("One").focus();
    fireEvent.keyDown(tab("One"), { key: "ArrowRight" });
    expect(document.activeElement).toBe(tab("Two"));
    expect(tab("Two").getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(tab("Two"), { key: "ArrowDown" });
    fireEvent.keyDown(tab("Three"), { key: "ArrowRight" });
    expect(tab("One").getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(tab("One"), { key: "ArrowUp" });
    expect(tab("Three").getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(tab("Three"), { key: "Home" });
    expect(tab("One").getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(tab("One"), { key: "End" });
    expect(tab("Three").getAttribute("aria-selected")).toBe("true");
  });

  it("ignores modified arrows and other keys", () => {
    render(<Harness />);
    fireEvent.keyDown(tab("One"), { key: "ArrowRight", ctrlKey: true });
    fireEvent.keyDown(tab("One"), { key: "a" });
    expect(tab("One").getAttribute("aria-selected")).toBe("true");
  });

  it("a horizontal strip reports its overflowing edges and centres the selected tab when it overflows", () => {
    render(<Harness />);
    const list = screen.getByRole("tablist") as HTMLDivElement;
    expect(list.getAttribute("data-scroll-edge")).toBe("");
    Object.defineProperty(list, "clientWidth", { configurable: true, value: 100 });
    Object.defineProperty(list, "scrollWidth", { configurable: true, value: 400 });
    Object.defineProperty(tab("Three"), "offsetLeft", { configurable: true, value: 250 });
    Object.defineProperty(tab("Three"), "offsetWidth", { configurable: true, value: 80 });
    list.scrollTo = ((options?: ScrollToOptions | number) => {
      list.scrollLeft = typeof options === "object" ? (options.left ?? 0) : 0;
    }) as typeof list.scrollTo;
    fireEvent.click(tab("Three"));
    expect(list.scrollLeft).toBe(240);
    fireEvent.scroll(list);
    expect(list.getAttribute("data-scroll-edge")).toBe("left right");
  });

  it("moves focus to the new selected tab when the selection changes from outside and focus was on a tab", () => {
    const { rerender } = render(<Controlled selected="one" />);
    tab("One").focus();
    rerender(<Controlled selected="three" />);
    expect(tab("Three").getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tab("Three"));
    expect((document.activeElement as HTMLElement).tabIndex).toBe(0);
  });

  it("leaves focus alone when it was outside the tab list", () => {
    const { rerender } = render(
      <>
        <button type="button">Elsewhere</button>
        <Controlled selected="one" />
      </>,
    );
    const other = screen.getByRole("button", { name: "Elsewhere" });
    other.focus();
    rerender(
      <>
        <button type="button">Elsewhere</button>
        <Controlled selected="two" />
      </>,
    );
    expect(document.activeElement).toBe(other);
  });

  it("a vertical rail does not scroll sideways, so it reports no edges", () => {
    render(<Harness orientation="vertical" />);
    expect(screen.getByRole("tablist").hasAttribute("data-scroll-edge")).toBe(false);
  });
});
