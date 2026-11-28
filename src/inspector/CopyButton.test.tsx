// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { translate } from "@/i18n";
import { CopyButton } from "./ui";

const t = (key: Parameters<typeof translate>[1], vars?: Record<string, string | number>) => translate("en", key, vars);

const writeText = vi.fn<(text: string) => Promise<void>>();

beforeEach(() => {
  vi.useFakeTimers();
  writeText.mockReset();
  writeText.mockResolvedValue(undefined);
  Object.defineProperty(globalThis.navigator, "clipboard", { value: { writeText }, configurable: true });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  Reflect.deleteProperty(globalThis.navigator, "clipboard");
});

const button = () => screen.getByRole("button", { name: "Copy" });
const iconClass = () => button().querySelector("svg")?.getAttribute("class") ?? "";
const status = () => screen.getByRole("status").textContent;
/** Lets React flush the state from the clipboard promise. */
const settle = () => act(async () => {
  await Promise.resolve();
});

describe("CopyButton (ui-ux-v2 §8.3)", () => {
  it("copies the text and turns its icon into a check for 1.2 s, then gives the copy icon back", async () => {
    render(<CopyButton text="hello" t={t} />);
    expect(iconClass()).toContain("lucide-copy");
    const sizeBefore = [button().querySelector("svg")?.getAttribute("width"), button().querySelector("svg")?.getAttribute("height")];

    fireEvent.click(button());
    await settle();

    expect(writeText).toHaveBeenCalledWith("hello");
    expect(iconClass()).toContain("lucide-check");
    expect(status()).toBe("Copied");
    expect(button().textContent).toBe("Copy");
    expect([button().querySelector("svg")?.getAttribute("width"), button().querySelector("svg")?.getAttribute("height")]).toEqual(sizeBefore);

    act(() => vi.advanceTimersByTime(1199));
    expect(iconClass()).toContain("lucide-check");

    act(() => vi.advanceTimersByTime(1));
    expect(iconClass()).toContain("lucide-copy");
    expect(status()).toBe("");
  });

  it("keeps the failure as text and does not show the check", async () => {
    writeText.mockRejectedValue(new Error("denied"));
    render(<CopyButton text="hello" t={t} />);

    fireEvent.click(button());
    await settle();

    expect(iconClass()).toContain("lucide-copy");
    expect(status()).toBe("Copy is not available here");

    act(() => vi.advanceTimersByTime(5000));
    expect(status()).toBe("Copy is not available here");
  });

  it("shows the failure, not the check, when a copy fails after an earlier success", async () => {
    render(<CopyButton text="hello" t={t} />);
    fireEvent.click(button());
    await settle();
    expect(iconClass()).toContain("lucide-check");

    writeText.mockRejectedValue(new Error("denied"));
    fireEvent.click(button());
    await settle();

    expect(iconClass()).toContain("lucide-copy");
    expect(status()).toBe("Copy is not available here");
  });

  it("clears its timer on unmount", async () => {
    const { unmount } = render(<CopyButton text="hello" t={t} />);
    fireEvent.click(button());
    await settle();
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("uses the label it is given", () => {
    render(<CopyButton text="x" t={t} label="Copy prompt" />);
    expect(screen.getByRole("button", { name: "Copy prompt" })).toBeTruthy();
    expect(writeText).not.toHaveBeenCalled();
  });
});
