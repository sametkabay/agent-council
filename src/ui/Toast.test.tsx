// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "./Toast.tsx";
import { TOAST_ACTION_MS, TOAST_MS, useToast, type ToastInput } from "./toastContext.ts";

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function Caller({ input, label = "Show" }: { input: ToastInput; label?: string }) {
  const show = useToast();
  return <button onClick={() => show(input)}>{label}</button>;
}

const setup = (input: ToastInput) =>
  render(
    <ToastProvider closeLabel="Dismiss">
      <Caller input={input} />
    </ToastProvider>,
  );

const fire = () => fireEvent.click(screen.getByRole("button", { name: "Show" }));

describe("Toast", () => {
  it("has its two live regions before anything is shown", () => {
    setup({ message: "hi" });
    expect(screen.getByRole("status")).toBeTruthy();
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(screen.queryByText("hi")).toBeNull();
  });

  it("info and success go to the polite region, danger to the assertive one", () => {
    const { unmount } = setup({ message: "polite" });
    fire();
    expect(screen.getByRole("status").textContent).toContain("polite");
    expect(screen.getByRole("alert").textContent).toBe("");
    unmount();
    setup({ tone: "danger", message: "urgent" });
    fire();
    expect(screen.getByRole("alert").textContent).toContain("urgent");
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("disappears after 5 seconds", () => {
    setup({ message: "bye" });
    fire();
    act(() => vi.advanceTimersByTime(TOAST_MS - 1));
    expect(screen.queryByText("bye")).not.toBeNull();
    act(() => vi.advanceTimersByTime(2));
    expect(screen.queryByText("bye")).toBeNull();
  });

  it("an action keeps it 6 seconds, runs when clicked and dismisses", () => {
    const onAction = vi.fn();
    setup({ message: "Saved", action: { label: "Undo", onAction } });
    fire();
    act(() => vi.advanceTimersByTime(TOAST_MS + 100));
    expect(screen.queryByText("Saved")).not.toBeNull();
    act(() => vi.advanceTimersByTime(TOAST_ACTION_MS - TOAST_MS));
    expect(screen.queryByText("Saved")).toBeNull();
    fire();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Saved")).toBeNull();
  });

  it("hovering holds the timer and leaving resumes with what was left", () => {
    setup({ message: "Hold" });
    fire();
    const toast = screen.getByText("Hold").closest(".toast") as HTMLElement;
    act(() => vi.advanceTimersByTime(3000));
    fireEvent.mouseEnter(toast);
    act(() => vi.advanceTimersByTime(60_000));
    expect(screen.queryByText("Hold")).not.toBeNull();
    fireEvent.mouseLeave(toast);
    act(() => vi.advanceTimersByTime(1900));
    expect(screen.queryByText("Hold")).not.toBeNull();
    act(() => vi.advanceTimersByTime(200));
    expect(screen.queryByText("Hold")).toBeNull();
  });

  it("keyboard focus inside holds it too", () => {
    setup({ message: "Focus" });
    fire();
    const toast = screen.getByText("Focus").closest(".toast") as HTMLElement;
    fireEvent.focus(toast);
    act(() => vi.advanceTimersByTime(20_000));
    expect(screen.queryByText("Focus")).not.toBeNull();
    fireEvent.blur(toast);
    act(() => vi.advanceTimersByTime(TOAST_MS + 10));
    expect(screen.queryByText("Focus")).toBeNull();
  });

  it("the close button dismisses at once", () => {
    setup({ message: "Close me" });
    fire();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText("Close me")).toBeNull();
  });

  it("keeps the last four", () => {
    render(
      <ToastProvider closeLabel="Dismiss">
        {["a", "b", "c", "d", "e"].map((message) => (
          <Caller key={message} input={{ message }} label={message} />
        ))}
      </ToastProvider>,
    );
    for (const name of ["a", "b", "c", "d", "e"]) fireEvent.click(screen.getByRole("button", { name }));
    expect(document.querySelectorAll(".toast").length).toBe(4);
    expect(document.querySelector(".toast__message")?.textContent).toBe("b");
  });

  it("useToast outside a provider says what is missing", () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<Caller input={{ message: "x" }} />)).toThrow(/ToastProvider/);
    quiet.mockRestore();
  });
});
