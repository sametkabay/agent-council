// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Button, IconButton } from "./Button.tsx";
import { Checkbox } from "./Checkbox.tsx";
import { ErrorSummary } from "./ErrorSummary.tsx";
import { PasswordField, TextField, Textarea } from "./Field.tsx";
import { Switch } from "./Switch.tsx";

afterEach(cleanup);

describe("TextField", () => {
  it("labels the input and wires the hint", () => {
    render(<TextField label="Name" hint="As on the card" />);
    const input = screen.getByLabelText("Name");
    expect(input.getAttribute("aria-describedby")).toBe(screen.getByText("As on the card").id);
    expect(input.hasAttribute("aria-invalid")).toBe(false);
  });

  it("an error marks it invalid and is read with the hint", () => {
    render(<TextField label="URL" hint="https://…" error="Not a URL" mono />);
    const input = screen.getByLabelText("URL");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    const ids = (input.getAttribute("aria-describedby") ?? "").split(" ");
    expect(ids.length).toBe(2);
    expect(document.getElementById(ids[1] ?? "")?.textContent).toBe("Not a URL");
    expect(input.className).toContain("input--invalid");
    expect(input.className).toContain("input--mono");
  });

  it("passes native props through, takes an id and a ref, and shows a checking spinner", () => {
    const ref = createRef<HTMLInputElement>();
    const onChange = vi.fn();
    render(<TextField label="Key" id="my-key" ref={ref} placeholder="sk-…" onChange={onChange} checking />);
    const input = screen.getByLabelText("Key");
    expect(input.id).toBe("my-key");
    expect(ref.current).toBe(input);
    fireEvent.change(input, { target: { value: "x" } });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(input.getAttribute("aria-busy")).toBe("true");
    expect(document.querySelector(".field__spinner")?.getAttribute("aria-hidden")).toBe("true");
  });
});

describe("Textarea", () => {
  it("labels, describes and flags like a text field", () => {
    render(<Textarea label="Question" error="Required" />);
    const area = screen.getByLabelText("Question");
    expect(area.tagName).toBe("TEXTAREA");
    expect(area.getAttribute("aria-invalid")).toBe("true");
    expect(area.className).toContain("input--area");
  });
});

describe("PasswordField", () => {
  it("masks until asked, and the toggle says what it will do", () => {
    render(<PasswordField label="API key" showLabel="Show key" hideLabel="Hide key" />);
    const input = screen.getByLabelText("API key") as HTMLInputElement;
    expect(input.type).toBe("password");
    expect(input.autocomplete).toBe("off");
    fireEvent.click(screen.getByRole("button", { name: "Show key" }));
    expect(input.type).toBe("text");
    const hide = screen.getByRole("button", { name: "Hide key" });
    expect(hide.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(hide);
    expect(input.type).toBe("password");
  });
});

describe("Button", () => {
  it("runs its click, takes a variant and an icon", () => {
    const onClick = vi.fn();
    render(
      <Button variant="primary" size="lg" icon={<i data-testid="icon" />} onClick={onClick}>
        Go
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Go" });
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(button.className).toContain("btn--primary");
    expect(button.className).toContain("btn--lg");
    expect(screen.getByTestId("icon")).toBeTruthy();
  });

  it("while loading it is busy, keeps its text and ignores clicks", () => {
    const onClick = vi.fn();
    render(
      <Button loading icon={<i data-testid="icon" />} onClick={onClick}>
        Save
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Save" });
    expect(button.getAttribute("aria-busy")).toBe("true");
    expect(screen.queryByTestId("icon")).toBeNull();
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("aria-disabled stays focusable and still clicks (the soft disabled of the design)", () => {
    const onClick = vi.fn();
    render(
      <Button aria-disabled="true" onClick={onClick}>
        New
      </Button>,
    );
    const button = screen.getByRole("button", { name: "New" }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("a real disabled button does not click", () => {
    const onClick = vi.fn();
    render(
      <Button disabled onClick={onClick}>
        Stop
      </Button>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(onClick).not.toHaveBeenCalled();
  });

  it("an icon button is named by its label, can drop the tooltip, and shows a spinner while loading", () => {
    const onClick = vi.fn();
    const { rerender } = render(<IconButton label="Delete" icon={<i />} tooltip={false} onClick={onClick} />);
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(onClick).toHaveBeenCalledTimes(1);
    rerender(<IconButton label="Delete" icon={<i data-testid="plain" />} loading onClick={onClick} />);
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("plain")).toBeNull();
    expect(screen.getByRole("button").getAttribute("aria-busy")).toBe("true");
  });
});

describe("Switch", () => {
  it("is a switch named by its label, described by its text, and toggles", () => {
    const onChange = vi.fn();
    render(<Switch checked label="Shortcuts" description="Single keys" onChange={onChange} />);
    const toggle = screen.getByRole("switch", { name: "Shortcuts" });
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect(toggle.getAttribute("aria-describedby")).toBe(screen.getByText("Single keys").id);
    fireEvent.click(toggle);
    expect(onChange).toHaveBeenCalledWith(false);
  });

  it("clicking the label toggles it too", () => {
    const onChange = vi.fn();
    render(<Switch checked={false} label="Shortcuts" onChange={onChange} />);
    fireEvent.click(screen.getByText("Shortcuts"));
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it("a disabled switch does not toggle", () => {
    const onChange = vi.fn();
    render(<Switch checked={false} label="Shortcuts" onChange={onChange} disabled />);
    fireEvent.click(screen.getByRole("switch"));
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("Checkbox", () => {
  it("is a native checkbox with a label", () => {
    const onChange = vi.fn();
    render(<Checkbox label="Remember" onChange={onChange} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Remember" }));
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});

describe("ErrorSummary", () => {
  it("offers a fix next to a line, and the fix is its own button", () => {
    const fix = vi.fn();
    render(<ErrorSummary title="Fix these" errors={[{ fieldId: "k", message: "The key is missing", action: { label: "Enter the key", onClick: fix } }, { fieldId: "q", message: "Write" }]} />);
    fireEvent.click(screen.getByRole("button", { name: "Enter the key" }));
    expect(fix).toHaveBeenCalledTimes(1);
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });

  it("renders nothing without errors", () => {
    const { container } = render(<ErrorSummary title="Fix these" errors={[]} />);
    expect(container.textContent).toBe("");
  });

  it("is an alert that can take focus, and each line moves focus to its field", () => {
    const ref = createRef<HTMLDivElement>();
    render(
      <>
        <ErrorSummary ref={ref} title="Fix these" errors={[{ fieldId: "q", message: "Write a question" }, { fieldId: "missing", message: "Gone" }]} />
        <input id="q" aria-label="Question" />
      </>,
    );
    const alert = screen.getByRole("alert");
    expect(alert.tabIndex).toBe(-1);
    ref.current?.focus();
    expect(document.activeElement).toBe(alert);
    fireEvent.click(screen.getByRole("link", { name: "Write a question" }));
    expect(document.activeElement).toBe(screen.getByLabelText("Question"));
    // A field that is gone leaves the link to do what a link does.
    const free = fireEvent.click(screen.getByRole("link", { name: "Gone" }));
    expect(free).toBe(true);
  });
});
