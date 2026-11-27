// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Badge } from "./Badge.tsx";
import { Banner } from "./Banner.tsx";
import { EmptyState } from "./EmptyState.tsx";
import { Kbd } from "./Kbd.tsx";
import { LogoMark } from "./LogoMark.tsx";
import { Skeleton } from "./Skeleton.tsx";
import { cx } from "./cx.ts";

afterEach(cleanup);

describe("Banner", () => {
  it("danger announces itself, info and warning stay quiet", () => {
    const { rerender } = render(<Banner tone="danger" title="Failed">Try again</Banner>);
    expect(screen.getByRole("alert").textContent).toContain("Failed");
    expect(screen.getByRole("alert").textContent).toContain("Try again");
    rerender(<Banner tone="warning">Careful</Banner>);
    expect(screen.queryByRole("alert")).toBeNull();
    rerender(<Banner>Plain</Banner>);
    expect(document.querySelector(".banner--info")).not.toBeNull();
  });

  it("can be told which live role to use and carries an action", () => {
    render(<Banner role="status" action={<button>Retry</button>}>Saved</Banner>);
    expect(screen.getByRole("status")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
  });
});

describe("Badge, Kbd, EmptyState, Skeleton", () => {
  it("badge states its tone in a class and its meaning in text", () => {
    render(<Badge tone="warning">Experimental</Badge>);
    expect(screen.getByText("Experimental").className).toContain("badge-v2--warning");
  });

  it("kbd is a kbd element", () => {
    render(<Kbd>⌘</Kbd>);
    expect(screen.getByText("⌘").tagName).toBe("KBD");
  });

  it("empty state shows title, text and action; the icon is decoration", () => {
    render(<EmptyState icon={<i />} title="Nothing yet" description="Add one" action={<button>Add</button>} />);
    expect(screen.getByRole("heading", { name: "Nothing yet" })).toBeTruthy();
    expect(screen.getByText("Add one")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add" })).toBeTruthy();
    expect(document.querySelector(".empty-state__icon")?.getAttribute("aria-hidden")).toBe("true");
  });

  it("empty state works with just a title", () => {
    render(<EmptyState title="Empty" />);
    expect(document.querySelector(".empty-state__text")).toBeNull();
    expect(document.querySelector(".empty-state__icon")).toBeNull();
    expect(document.querySelector(".empty-state__action")).toBeNull();
  });

  it("skeleton is hidden from assistive tech, as lines or as a card", () => {
    const { container, rerender } = render(<Skeleton lines={3} />);
    expect(container.querySelectorAll(".skeleton--line").length).toBe(3);
    expect(container.querySelectorAll(".skeleton--short").length).toBe(1);
    expect(container.firstElementChild?.getAttribute("aria-hidden")).toBe("true");
    rerender(<Skeleton lines={0} />);
    expect(container.querySelectorAll(".skeleton--line").length).toBe(1);
    expect(container.querySelectorAll(".skeleton--short").length).toBe(0);
    rerender(<Skeleton variant="card" />);
    expect(container.querySelector(".skeleton--card")?.getAttribute("aria-hidden")).toBe("true");
  });
});

describe("LogoMark and cx", () => {
  it("the mark is decoration with three seats and a table dot", () => {
    const { container } = render(<LogoMark size={20} />);
    const svg = container.querySelector("svg");
    expect(svg?.getAttribute("aria-hidden")).toBe("true");
    expect(svg?.getAttribute("width")).toBe("20");
    expect(container.querySelectorAll("circle").length).toBe(5);
  });

  it("cx joins what is truthy", () => {
    expect(cx("a", false, null, undefined, "", "b")).toBe("a b");
  });
});
