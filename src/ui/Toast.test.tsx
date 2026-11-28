// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createPortal } from "react-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "./Toast.tsx";
import { popOverlay, pushOverlay, TOAST_ACTION_MS, TOAST_MS, useToast, type ToastInput } from "./toastContext.ts";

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
    fireEvent.pointerEnter(toast, { pointerType: "mouse" });
    act(() => vi.advanceTimersByTime(60_000));
    expect(screen.queryByText("Hold")).not.toBeNull();
    fireEvent.pointerLeave(toast, { pointerType: "mouse" });
    act(() => vi.advanceTimersByTime(1900));
    expect(screen.queryByText("Hold")).not.toBeNull();
    act(() => vi.advanceTimersByTime(200));
    expect(screen.queryByText("Hold")).toBeNull();
  });

  it("a touch does not hold it: a tap that never 'leaves' cannot keep it on screen", () => {
    setup({ message: "Tapped" });
    fire();
    const toast = screen.getByText("Tapped").closest(".toast") as HTMLElement;
    fireEvent.pointerEnter(toast, { pointerType: "touch" });
    act(() => vi.advanceTimersByTime(TOAST_MS + 10));
    expect(screen.queryByText("Tapped")).toBeNull();
  });

  it("keyboard focus inside holds it too, and leaving the toast resumes the clock", () => {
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

  it("the clock runs again once the pointer has left, with no focus in the toast", () => {
    setup({ message: "Stays off" });
    fire();
    const toast = screen.getByText("Stays off").closest(".toast") as HTMLElement;
    fireEvent.pointerEnter(toast, { pointerType: "mouse" });
    fireEvent.pointerLeave(toast, { pointerType: "mouse" });
    act(() => vi.advanceTimersByTime(TOAST_MS + 10));
    expect(screen.queryByText("Stays off")).toBeNull();
  });

  it("focus moving between the toast's own buttons does not restart the clock", () => {
    setup({ message: "Undo me", action: { label: "Undo", onAction: () => {} } });
    fire();
    const toast = screen.getByText("Undo me").closest(".toast") as HTMLElement;
    const undo = screen.getByRole("button", { name: "Undo" });
    const close = screen.getByRole("button", { name: "Dismiss" });
    act(() => vi.advanceTimersByTime(TOAST_ACTION_MS - 1000));
    fireEvent.focus(undo);
    fireEvent.blur(undo, { relatedTarget: close });
    // Had the move between the buttons resumed the clock, the 1 s left would run out here.
    act(() => vi.advanceTimersByTime(1500));
    expect(screen.queryByText("Undo me")).not.toBeNull();
    fireEvent.focus(close);
    fireEvent.blur(close, { relatedTarget: toast });
    act(() => vi.advanceTimersByTime(20_000));
    expect(screen.queryByText("Undo me")).not.toBeNull();
    fireEvent.blur(toast);
    act(() => vi.advanceTimersByTime(1000 + 10));
    expect(screen.queryByText("Undo me")).toBeNull();
  });

  it("the close button dismisses at once", () => {
    setup({ message: "Close me" });
    fire();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText("Close me")).toBeNull();
  });

  it("closing a toast that has focus returns focus to the control that raised it", () => {
    setup({ message: "Back" });
    const raiser = screen.getByRole("button", { name: "Show" });
    raiser.focus();
    fire();
    const close = screen.getByRole("button", { name: "Dismiss" });
    close.focus();
    fireEvent.click(close);
    expect(screen.queryByText("Back")).toBeNull();
    expect(document.activeElement).toBe(raiser);
  });

  it("closing with focus in one toast never leaves focus in another", () => {
    render(
      <ToastProvider closeLabel="Dismiss">
        <Caller input={{ message: "first" }} label="one" />
        <Caller input={{ message: "second" }} label="two" />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "one" }));
    fireEvent.click(screen.getByRole("button", { name: "two" }));
    const [, second] = Array.from(document.querySelectorAll<HTMLButtonElement>(".toast__close"));
    second!.focus();
    fireEvent.click(second!);
    expect(screen.queryByText("second")).toBeNull();
    expect(document.activeElement?.closest(".toast")).toBeFalsy();
  });

  it("the same message again replaces the one on screen instead of stacking", () => {
    setup({ message: "Same" });
    fire();
    act(() => vi.advanceTimersByTime(4000));
    fire();
    expect(document.querySelectorAll(".toast").length).toBe(1);
    act(() => vi.advanceTimersByTime(TOAST_MS - 100));
    expect(screen.queryByText("Same")).not.toBeNull();
    act(() => vi.advanceTimersByTime(200));
    expect(screen.queryByText("Same")).toBeNull();
  });

  it("keeps the last two: a third drops the oldest", () => {
    render(
      <ToastProvider closeLabel="Dismiss">
        {["a", "b", "c", "d"].map((message) => (
          <Caller key={message} input={{ message }} label={message} />
        ))}
      </ToastProvider>,
    );
    for (const name of ["a", "b", "c"]) fireEvent.click(screen.getByRole("button", { name }));
    const messages = Array.from(document.querySelectorAll(".toast__message")).map((el) => el.textContent);
    expect(messages).toEqual(["b", "c"]);
    fireEvent.click(screen.getByRole("button", { name: "d" }));
    expect(Array.from(document.querySelectorAll(".toast__message")).map((el) => el.textContent)).toEqual(["c", "d"]);
  });

  it("two at most across both regions: the oldest goes, whichever region it is in", () => {
    render(
      <ToastProvider closeLabel="Dismiss">
        <Caller input={{ message: "calm" }} label="calm" />
        <Caller input={{ tone: "danger", message: "boom" }} label="boom" />
        <Caller input={{ message: "later" }} label="later" />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "calm" }));
    fireEvent.click(screen.getByRole("button", { name: "boom" }));
    fireEvent.click(screen.getByRole("button", { name: "later" }));
    expect(document.querySelectorAll(".toast").length).toBe(2);
    expect(screen.queryByText("calm", { selector: ".toast__message" })).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain("boom");
    expect(screen.getByRole("status").textContent).toContain("later");
  });

  describe("with a modal dialog", () => {
    /** An open modal as `Modal` registers it: the toast region moves into it. */
    const openModal = () => {
      const dialog = document.createElement("dialog");
      const inside = document.createElement("button");
      inside.textContent = "In the dialog";
      dialog.setAttribute("open", "");
      dialog.append(inside);
      document.body.append(dialog);
      act(() => pushOverlay(dialog));
      return { dialog, inside, close: () => act(() => popOverlay(dialog)) };
    };
    afterEach(() =>
      document.querySelectorAll("dialog").forEach((el) => {
        popOverlay(el);
        el.remove();
      }),
    );

    it("moving into and out of a dialog keeps the time that was left", () => {
      setup({ message: "Carried" });
      fire();
      act(() => vi.advanceTimersByTime(3000));
      const modal = openModal();
      expect(modal.dialog.querySelector(".toast")).not.toBeNull();
      act(() => vi.advanceTimersByTime(1500));
      modal.close();
      expect(document.querySelector("dialog .toast")).toBeNull();
      expect(screen.queryByText("Carried")).not.toBeNull();
      // 3000 + 1500 spent: 500 ms left, not a fresh 5000.
      act(() => vi.advanceTimersByTime(400));
      expect(screen.queryByText("Carried")).not.toBeNull();
      act(() => vi.advanceTimersByTime(200));
      expect(screen.queryByText("Carried")).toBeNull();
    });

    it("the clock keeps running while the toast is inside the dialog", () => {
      setup({ message: "Held" });
      fire();
      act(() => vi.advanceTimersByTime(2000));
      const modal = openModal();
      act(() => vi.advanceTimersByTime(2900));
      expect(screen.queryByText("Held")).not.toBeNull();
      act(() => vi.advanceTimersByTime(200));
      expect(screen.queryByText("Held")).toBeNull();
      modal.close();
    });

    it("closing a focused toast whose raiser is behind the modal returns focus into the modal", () => {
      setup({ message: "Behind" });
      const raiser = screen.getByRole("button", { name: "Show" });
      raiser.focus();
      fire();
      const modal = openModal();
      const close = screen.getByRole("button", { name: "Dismiss" });
      close.focus();
      fireEvent.click(close);
      expect(screen.queryByText("Behind")).toBeNull();
      expect(document.activeElement).toBe(modal.inside);
      modal.close();
    });

    /** A modal whose controls are given in order; each is a button with the extras the case needs. */
    const modalWith = (controls: Array<{ label: string; setup?: (el: HTMLButtonElement) => void }>) => {
      const modal = openModal();
      modal.inside.remove();
      const buttons = controls.map(({ label, setup }) => {
        const el = document.createElement("button");
        el.textContent = label;
        setup?.(el);
        modal.dialog.append(el);
        return el;
      });
      return { ...modal, buttons };
    };
    /** Raises a toast from a control that is behind the modal, then closes it with focus in the toast. */
    const closeFocusedToastBehind = () => {
      setup({ message: "Gone" });
      const raiser = screen.getByRole("button", { name: "Show" });
      raiser.focus();
      fire();
    };
    const closeFocused = () => {
      const close = screen.getByRole("button", { name: "Dismiss" });
      close.focus();
      fireEvent.click(close);
    };

    it("with the raiser behind the modal, focus skips a disabled and a hidden control for the first that takes it", () => {
      const modal = modalWith([
        { label: "Off", setup: (el) => (el.disabled = true) },
        { label: "Hidden", setup: (el) => (el.hidden = true) },
        { label: "Aria hidden", setup: (el) => el.setAttribute("aria-hidden", "true") },
        { label: "Usable" },
        { label: "Later" },
      ]);
      closeFocusedToastBehind();
      closeFocused();
      expect(screen.queryByText("Gone")).toBeNull();
      expect(document.activeElement).toBe(modal.buttons[3]);
      modal.close();
    });

    it("the modal's [data-autofocus] control comes before the other candidates", () => {
      const modal = modalWith([{ label: "First" }, { label: "Preferred", setup: (el) => el.setAttribute("data-autofocus", "") }]);
      closeFocusedToastBehind();
      closeFocused();
      expect(document.activeElement).toBe(modal.buttons[1]);
      modal.close();
    });

    it("a candidate that refuses focus is passed over: the next one that takes it gets focus", () => {
      const refuse = (el: HTMLButtonElement) => (el.focus = () => {});
      const modal = modalWith([{ label: "Refuses", setup: refuse }, { label: "Takes it" }]);
      closeFocusedToastBehind();
      closeFocused();
      expect(document.activeElement).toBe(modal.buttons[1]);
      modal.close();
    });

    it("when no candidate takes focus, it is released and does not stay in the closed toast", () => {
      const refuse = (el: HTMLButtonElement) => (el.focus = () => {});
      const modal = modalWith([{ label: "A", setup: refuse }, { label: "B", setup: refuse }]);
      closeFocusedToastBehind();
      closeFocused();
      expect(screen.queryByText("Gone")).toBeNull();
      expect(document.activeElement).toBe(document.body);
      modal.close();
    });

    it("a raiser inside the modal that refuses focus still leaves focus in the modal", () => {
      const modal = openModal();
      render(
        <ToastProvider closeLabel="Dismiss">
          {createPortal(<Caller input={{ message: "Refused" }} label="Raise" />, modal.dialog)}
        </ToastProvider>,
      );
      const raiser = screen.getByRole("button", { name: "Raise" });
      raiser.focus();
      fireEvent.click(raiser);
      const close = screen.getByRole("button", { name: "Dismiss" });
      close.focus();
      raiser.focus = () => {};
      fireEvent.click(close);
      expect(screen.queryByText("Refused")).toBeNull();
      expect(document.activeElement).toBe(modal.inside);
      modal.close();
    });
  });

  it("a toast pushed out by newer ones while it has focus hands focus back to its raiser", () => {
    render(
      <ToastProvider closeLabel="Dismiss">
        <Caller input={{ message: "a" }} label="a" />
        <Caller input={{ message: "b" }} label="b" />
        <Caller input={{ message: "c" }} label="c" />
      </ToastProvider>,
    );
    const a = screen.getByRole("button", { name: "a" });
    a.focus();
    fireEvent.click(a);
    fireEvent.click(screen.getByRole("button", { name: "b" }));
    const [oldest] = Array.from(document.querySelectorAll<HTMLButtonElement>(".toast__close"));
    oldest!.focus();
    expect(document.activeElement).toBe(oldest);
    fireEvent.click(screen.getByRole("button", { name: "c" }));
    expect(screen.queryByText("a", { selector: ".toast__message" })).toBeNull();
    expect(document.activeElement).toBe(a);
  });

  it("a toast raised while focus is in another toast inherits that toast's raiser", () => {
    render(
      <ToastProvider closeLabel="Dismiss">
        <Caller input={{ message: "first" }} label="one" />
        <Caller input={{ message: "second" }} label="two" />
      </ToastProvider>,
    );
    const raiser = screen.getByRole("button", { name: "one" });
    raiser.focus();
    fireEvent.click(raiser);
    // Focus is in the first toast when the second is raised (as when its own Undo raises the next).
    const [firstClose] = Array.from(document.querySelectorAll<HTMLButtonElement>(".toast__close"));
    firstClose!.focus();
    fireEvent.click(screen.getByRole("button", { name: "two" }));
    const [, secondClose] = Array.from(document.querySelectorAll<HTMLButtonElement>(".toast__close"));
    secondClose!.focus();
    fireEvent.click(secondClose!);
    expect(screen.queryByText("second")).toBeNull();
    expect(document.activeElement).toBe(raiser);
  });

  it("the same message replacing a toast that has focus hands focus back to its raiser", () => {
    setup({ message: "Again" });
    const raiser = screen.getByRole("button", { name: "Show" });
    raiser.focus();
    fire();
    screen.getByRole("button", { name: "Dismiss" }).focus();
    fire();
    expect(document.querySelectorAll(".toast").length).toBe(1);
    expect(document.activeElement).toBe(raiser);
  });

  it("useToast outside a provider says what is missing", () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<Caller input={{ message: "x" }} />)).toThrow(/ToastProvider/);
    quiet.mockRestore();
  });
});
