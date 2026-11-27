// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { Segmented } from "./Segmented.tsx";

afterEach(cleanup);

const options = [
  { value: "a", label: "Alpha" },
  { value: "b", label: "Beta" },
  { value: "c", label: "Gamma" },
] as const;

function Harness({ start = "a" }: { start?: "a" | "b" | "c" }) {
  const [value, setValue] = useState<"a" | "b" | "c">(start);
  return <Segmented value={value} onChange={setValue} options={options} label="Letters" />;
}

const radio = (name: string) => screen.getByRole("radio", { name });

describe("Segmented", () => {
  it("is a radio group with one checked choice and one tab stop", () => {
    render(<Harness start="b" />);
    expect(screen.getByRole("radiogroup", { name: "Letters" })).toBeTruthy();
    expect(radio("Beta").getAttribute("aria-checked")).toBe("true");
    expect(radio("Alpha").getAttribute("aria-checked")).toBe("false");
    expect(radio("Beta").tabIndex).toBe(0);
    expect(radio("Alpha").tabIndex).toBe(-1);
    expect(radio("Gamma").tabIndex).toBe(-1);
  });

  it("clicking chooses", () => {
    render(<Harness />);
    fireEvent.click(radio("Gamma"));
    expect(radio("Gamma").getAttribute("aria-checked")).toBe("true");
    expect(radio("Alpha").getAttribute("aria-checked")).toBe("false");
  });

  it("the arrow keys move focus and choice together, and wrap", () => {
    render(<Harness />);
    radio("Alpha").focus();
    fireEvent.keyDown(radio("Alpha"), { key: "ArrowRight" });
    expect(radio("Beta").getAttribute("aria-checked")).toBe("true");
    expect(document.activeElement).toBe(radio("Beta"));
    fireEvent.keyDown(radio("Beta"), { key: "ArrowDown" });
    fireEvent.keyDown(radio("Gamma"), { key: "ArrowRight" });
    expect(radio("Alpha").getAttribute("aria-checked")).toBe("true");
    fireEvent.keyDown(radio("Alpha"), { key: "ArrowLeft" });
    expect(radio("Gamma").getAttribute("aria-checked")).toBe("true");
    expect(document.activeElement).toBe(radio("Gamma"));
  });

  it("Home and End jump, other keys do nothing", () => {
    render(<Harness start="b" />);
    fireEvent.keyDown(radio("Beta"), { key: "End" });
    expect(radio("Gamma").getAttribute("aria-checked")).toBe("true");
    fireEvent.keyDown(radio("Gamma"), { key: "Home" });
    expect(radio("Alpha").getAttribute("aria-checked")).toBe("true");
    fireEvent.keyDown(radio("Alpha"), { key: "x" });
    expect(radio("Alpha").getAttribute("aria-checked")).toBe("true");
  });

  it("moves the thumb with CSS variables, so no layout is measured", () => {
    render(<Harness start="c" />);
    const group = screen.getByRole("radiogroup");
    expect(group.style.getPropertyValue("--seg-count")).toBe("3");
    expect(group.style.getPropertyValue("--seg-index")).toBe("2");
  });
});
