// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { Stepper } from "./Stepper.tsx";

afterEach(cleanup);

function Harness({ start = 3 }: { start?: number }) {
  const [value, setValue] = useState(start);
  return <Stepper value={value} min={2} max={6} label="Agents" decreaseLabel="Fewer" increaseLabel="More" onChange={setValue} />;
}

describe("Stepper", () => {
  it("is a named group with a live value and two buttons", () => {
    render(<Harness />);
    expect(screen.getByRole("group", { name: "Agents" })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("3");
    expect(screen.getByRole("status").getAttribute("aria-label")).toBe("Agents: 3");
  });

  it("steps up and down by one", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    expect(screen.getByRole("status").textContent).toBe("5");
    fireEvent.click(screen.getByRole("button", { name: "Fewer" }));
    expect(screen.getByRole("status").textContent).toBe("4");
  });

  it("stops at the limits: the button is disabled, not silently ignored", () => {
    render(<Harness start={2} />);
    expect((screen.getByRole("button", { name: "Fewer" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "More" }) as HTMLButtonElement).disabled).toBe(false);
    cleanup();
    render(<Harness start={6} />);
    expect((screen.getByRole("button", { name: "More" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Fewer" }) as HTMLButtonElement).disabled).toBe(false);
  });
});
