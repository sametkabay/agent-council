// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installDialogPolyfill } from "@/testing/domHelpers";
import { Dialog } from "./Dialog.tsx";
import { Drawer } from "./Drawer.tsx";

beforeEach(installDialogPolyfill);
afterEach(cleanup);

function Harness({ onClose = () => {} }: { onClose?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Open it</button>
      <Dialog
        open={open}
        onClose={() => {
          onClose();
          setOpen(false);
        }}
        title="Hello"
        closeLabel="Close hello"
      >
        <button data-autofocus="">First</button>
        <button>Second</button>
      </Dialog>
    </>
  );
}

const dialog = () => document.querySelector("dialog") as HTMLDialogElement;

describe("Dialog", () => {
  it("is closed until opened, and named by its title", () => {
    render(<Harness />);
    expect(dialog().open).toBe(false);
    expect(dialog().getAttribute("aria-labelledby")).toBe(dialog().querySelector("h2")?.id);
    expect(dialog().querySelector("h2")?.textContent).toBe("Hello");
  });

  it("opens, moves focus to the marked element and gives it back on close", () => {
    render(<Harness />);
    const opener = screen.getByRole("button", { name: "Open it" });
    opener.focus();
    fireEvent.click(opener);
    expect(dialog().open).toBe(true);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "First" }));
    fireEvent.click(screen.getByRole("button", { name: "Close hello" }));
    expect(dialog().open).toBe(false);
    expect(document.activeElement).toBe(opener);
  });

  it("Esc (the cancel event) asks the owner to close instead of closing by itself", () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: "Open it" }));
    const cancel = new Event("cancel", { cancelable: true });
    act(() => {
      dialog().dispatchEvent(cancel);
    });
    expect(cancel.defaultPrevented).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(dialog().open).toBe(false);
  });

  it("an owner that keeps it open keeps it open", () => {
    const onClose = vi.fn();
    render(
      <Dialog open onClose={onClose} title="Stay" closeLabel="Close">
        <p>body</p>
      </Dialog>,
    );
    act(() => {
      dialog().dispatchEvent(new Event("cancel", { cancelable: true }));
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(dialog().open).toBe(true);
  });

  it("a click on the scrim closes, a click on the card does not", () => {
    const onClose = vi.fn();
    render(
      <Dialog open onClose={onClose} title="Scrim" closeLabel="Close">
        <p>body</p>
      </Dialog>,
    );
    dialog().getBoundingClientRect = () => ({ top: 100, left: 100, right: 300, bottom: 300, width: 200, height: 200, x: 100, y: 100, toJSON: () => ({}) });
    fireEvent.click(dialog(), { clientX: 200, clientY: 200 });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(dialog(), { clientX: 10, clientY: 10 });
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(dialog(), { clientX: 0, clientY: 0 });
    fireEvent.click(screen.getByText("body"), { clientX: 10, clientY: 10 });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("a close made by the browser while the owner still says open is reported", () => {
    const onClose = vi.fn();
    render(
      <Dialog open onClose={onClose} title="Browser" closeLabel="Close">
        <p>body</p>
      </Dialog>,
    );
    act(() => {
      dialog().removeAttribute("open");
      dialog().dispatchEvent(new Event("close"));
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("a late close event of an earlier closing is ignored once the owner has reopened it", () => {
    const onClose = vi.fn();
    render(
      <Dialog open onClose={onClose} title="Again" closeLabel="Close">
        <p>body</p>
      </Dialog>,
    );
    // The browser delivers `close` a moment after `close()`; by then the dialog is open again.
    act(() => {
      dialog().dispatchEvent(new Event("close"));
    });
    expect(dialog().open).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("does not take the focus back when it went somewhere else on purpose", () => {
    function Two() {
      const [open, setOpen] = useState(true);
      return (
        <>
          <button>Elsewhere</button>
          <Dialog open={open} onClose={() => setOpen(false)} title="T" closeLabel="Close">
            <button>Inside</button>
          </Dialog>
        </>
      );
    }
    render(<Two />);
    screen.getByRole("button", { name: "Elsewhere" }).focus();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Elsewhere" }));
  });

  it("works without showModal (an old browser): it still opens by the attribute", () => {
    // @ts-expect-error the test removes what the browser should provide
    delete globalThis.HTMLDialogElement.prototype.showModal;
    // @ts-expect-error see above
    delete globalThis.HTMLDialogElement.prototype.close;
    function Old() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button onClick={() => setOpen(!open)}>Toggle</button>
          <Dialog open={open} onClose={() => setOpen(false)} title="Old" closeLabel="Close">
            <p>x</p>
          </Dialog>
        </>
      );
    }
    render(<Old />);
    fireEvent.click(screen.getByRole("button", { name: "Toggle" }));
    expect(dialog().hasAttribute("open")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Toggle" }));
    expect(dialog().hasAttribute("open")).toBe(false);
  });

  it("carries its size and sheet classes, and a footer when given one", () => {
    render(
      <Dialog open onClose={() => {}} title="Big" closeLabel="Close" size="lg" sheetOnPhone footer={<button>Done</button>}>
        <p>x</p>
      </Dialog>,
    );
    expect(dialog().className).toContain("modal--lg");
    expect(dialog().className).toContain("modal--sheet");
    expect(screen.getByRole("button", { name: "Done" })).toBeTruthy();
  });
});

describe("Drawer", () => {
  it("slides in from the right by default and from the bottom when asked", () => {
    const { rerender } = render(
      <Drawer open onClose={() => {}} title="Side" closeLabel="Close">
        <p>x</p>
      </Drawer>,
    );
    expect(dialog().className).toContain("modal--drawer-right");
    rerender(
      <Drawer open onClose={() => {}} title="Side" closeLabel="Close" side="bottom">
        <p>x</p>
      </Drawer>,
    );
    expect(dialog().className).toContain("modal--drawer-bottom");
  });
});
