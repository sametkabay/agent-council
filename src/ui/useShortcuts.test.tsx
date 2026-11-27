// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { modKeyLabel, startShortcutLabel } from "./modKey.ts";
import { singleKeyAction, useSingleKeyShortcuts, type KeyLike, type TargetLike } from "./useShortcuts.ts";

afterEach(cleanup);

const key = (name: string, extra: Partial<KeyLike> = {}): KeyLike => ({ key: name, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...extra });
const body: TargetLike = { tag: "body", role: null, editable: false };

describe("singleKeyAction", () => {
  it("maps / n h ? to focus, new, history and help", () => {
    expect(singleKeyAction(key("/"), body, false)).toBe("focus");
    expect(singleKeyAction(key("n"), body, false)).toBe("new");
    expect(singleKeyAction(key("N"), body, false)).toBe("new");
    expect(singleKeyAction(key("h"), body, false)).toBe("history");
    expect(singleKeyAction(key("?", { shiftKey: true }), body, false)).toBe("help");
    expect(singleKeyAction(key("x"), body, false)).toBeNull();
  });

  it("never fires in a text field, a widget with its own keys, or an editable area", () => {
    for (const tag of ["input", "textarea", "select"]) expect(singleKeyAction(key("n"), { tag, role: null, editable: false }, false)).toBeNull();
    for (const role of ["textbox", "combobox", "searchbox", "listbox", "option", "menuitem", "spinbutton"]) {
      expect(singleKeyAction(key("h"), { tag: "div", role, editable: false }, false)).toBeNull();
    }
    expect(singleKeyAction(key("/"), { tag: "div", role: null, editable: true }, false)).toBeNull();
    expect(singleKeyAction(key("?", { shiftKey: true }), { tag: "textarea", role: null, editable: false }, false)).toBeNull();
  });

  it("never fires with a modifier held, with Shift on a letter, behind a dialog, or after the key was handled", () => {
    expect(singleKeyAction(key("n", { ctrlKey: true }), body, false)).toBeNull();
    expect(singleKeyAction(key("n", { metaKey: true }), body, false)).toBeNull();
    expect(singleKeyAction(key("n", { altKey: true }), body, false)).toBeNull();
    expect(singleKeyAction(key("n", { shiftKey: true }), body, false)).toBeNull();
    expect(singleKeyAction(key("n"), body, true)).toBeNull();
    expect(singleKeyAction(key("n", { defaultPrevented: true }), body, false)).toBeNull();
  });
});

describe("useSingleKeyShortcuts", () => {
  function Host({ enabled, handlers }: { enabled: boolean; handlers: Record<"focus" | "new" | "history" | "help", () => void> }) {
    useSingleKeyShortcuts(enabled, handlers);
    return (
      <>
        <input aria-label="field" />
        <button type="button">plain</button>
      </>
    );
  }
  const handlers = () => ({ focus: vi.fn(), new: vi.fn(), history: vi.fn(), help: vi.fn() });

  it("runs the handler for a key outside a field and stops the browser's own action", () => {
    const h = handlers();
    render(<Host enabled handlers={h} />);
    const event = new KeyboardEvent("keydown", { key: "h", bubbles: true, cancelable: true });
    window.dispatchEvent(event);
    expect(h.history).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
    fireEvent.keyDown(window, { key: "?", shiftKey: true });
    expect(h.help).toHaveBeenCalledTimes(1);
  });

  it("stays quiet inside the text field, and when the switch in Settings is off", () => {
    const h = handlers();
    const { getByLabelText, rerender } = render(<Host enabled handlers={h} />);
    getByLabelText("field").focus();
    fireEvent.keyDown(window, { key: "n" });
    expect(h.new).not.toHaveBeenCalled();
    (document.activeElement as HTMLElement).blur();
    rerender(<Host enabled={false} handlers={h} />);
    fireEvent.keyDown(window, { key: "n" });
    expect(h.new).not.toHaveBeenCalled();
    rerender(<Host enabled handlers={h} />);
    fireEvent.keyDown(window, { key: "n" });
    expect(h.new).toHaveBeenCalledTimes(1);
  });

  it("stays quiet while a dialog is open", () => {
    const h = handlers();
    render(<Host enabled handlers={h} />);
    const dialog = document.createElement("dialog");
    dialog.setAttribute("open", "");
    document.body.append(dialog);
    fireEvent.keyDown(window, { key: "n" });
    expect(h.new).not.toHaveBeenCalled();
    dialog.remove();
  });
});

describe("the modifier label", () => {
  it("is ⌘ on Apple systems and Ctrl elsewhere", () => {
    expect(modKeyLabel("MacIntel")).toBe("⌘");
    expect(modKeyLabel("iPhone")).toBe("⌘");
    expect(modKeyLabel("Win32")).toBe("Ctrl");
    expect(modKeyLabel("Linux x86_64")).toBe("Ctrl");
    expect(startShortcutLabel("MacIntel")).toBe("⌘↵");
    expect(startShortcutLabel("Win32")).toBe("Ctrl↵");
  });
});
