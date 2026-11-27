import { useEffect, useRef } from "react";

export type ShortcutAction = "focus" | "new" | "history" | "help";

export interface KeyLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  defaultPrevented?: boolean;
}

export interface TargetLike {
  tag: string;
  role: string | null;
  editable: boolean;
}

const TEXT_TAGS = new Set(["input", "textarea", "select"]);
const TEXT_ROLES = new Set(["textbox", "combobox", "searchbox", "spinbutton", "listbox", "option", "menuitem"]);

/**
 * Which single-key shortcut a press means (ui-ux-v2 §5.6), or `null`. Single keys never fire in a
 * text field, in a widget that has its own keys, with a modifier held, or while a dialog is open:
 * they would steal letters from the user (WCAG 2.1.4). `?` is the one key that needs Shift.
 */
export function singleKeyAction(key: KeyLike, target: TargetLike, dialogOpen: boolean): ShortcutAction | null {
  if (key.defaultPrevented || key.ctrlKey || key.metaKey || key.altKey || dialogOpen) return null;
  if (target.editable || TEXT_TAGS.has(target.tag) || TEXT_ROLES.has(target.role ?? "")) return null;
  if (key.key === "?") return "help";
  if (key.shiftKey) return null;
  if (key.key === "/") return "focus";
  const lower = key.key.toLowerCase();
  if (lower === "n") return "new";
  if (lower === "h") return "history";
  return null;
}

function targetOf(element: Element | null): TargetLike {
  return {
    tag: element?.tagName.toLowerCase() ?? "",
    role: element?.getAttribute("role") ?? null,
    editable: (element as HTMLElement | null)?.isContentEditable === true,
  };
}

/**
 * Wires the single-key shortcuts to `handlers`. `enabled` is the "Keyboard shortcuts" switch in
 * Settings → General; keys with a modifier are wired elsewhere and always work.
 */
export function useSingleKeyShortcuts(enabled: boolean, handlers: Record<ShortcutAction, () => void>): void {
  const latest = useRef(handlers);
  useEffect(() => {
    latest.current = handlers;
  });
  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const dialogOpen = globalThis.document.querySelector("dialog[open]") !== null;
      const action = singleKeyAction(event, targetOf(globalThis.document.activeElement), dialogOpen);
      if (!action) return;
      event.preventDefault();
      latest.current[action]();
    };
    globalThis.addEventListener("keydown", onKeyDown);
    return () => globalThis.removeEventListener("keydown", onKeyDown);
  }, [enabled]);
}
