export type ReplayAction = "back" | "forward" | "toggle" | "start" | "end" | "prevPhase" | "nextPhase";

export interface KeyInfo {
  key: string;
  shiftKey: boolean;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
}

export interface TargetInfo {
  tag: string;
  role: string | null;
  editable: boolean;
}

const TEXT_TAGS = new Set(["input", "textarea", "select"]);
/** Roles whose own keys include ←/→. */
const OWN_HORIZONTAL = new Set(["tab", "tree", "treeitem", "radio", "slider", "spinbutton"]);
/** Roles whose own keys include Home/End. */
const OWN_ENDS = new Set(["tab", "tree", "treeitem", "listbox", "option", "radio", "row", "slider", "spinbutton"]);
/** Roles and tags that act on Space themselves. */
const OWN_SPACE = new Set(["button", "switch", "checkbox", "radio", "tab", "option", "row", "link", "menuitem"]);
const OWN_SPACE_TAGS = new Set(["button", "a", "summary"]);

export function targetInfo(element: Element | null): TargetInfo {
  if (!element) return { tag: "", role: null, editable: false };
  return {
    tag: element.tagName.toLowerCase(),
    role: element.getAttribute("role"),
    editable: (element as HTMLElement).isContentEditable === true,
  };
}

/**
 * Which replay action a key press means, given where focus is (WCAG 2.1.4). Shortcuts yield to
 * fields and to widgets that use the same key (tabs, listboxes, radio groups, switches, buttons).
 * `Alt+←/→` is the backup that works from anywhere, fields included.
 */
export function actionForKey(key: KeyInfo, target: TargetInfo): ReplayAction | null {
  if (key.ctrlKey || key.metaKey) return null;
  if (key.altKey) {
    if (key.shiftKey) return null;
    if (key.key === "ArrowLeft") return "back";
    if (key.key === "ArrowRight") return "forward";
    return null;
  }
  if (target.editable || TEXT_TAGS.has(target.tag)) return null;
  const role = target.role ?? "";
  if (key.key === "ArrowLeft" || key.key === "ArrowRight") {
    if (OWN_HORIZONTAL.has(role)) return null;
    if (key.shiftKey) return key.key === "ArrowLeft" ? "prevPhase" : "nextPhase";
    return key.key === "ArrowLeft" ? "back" : "forward";
  }
  if (key.shiftKey) return null;
  if (key.key === " ") {
    if (OWN_SPACE.has(role) || OWN_SPACE_TAGS.has(target.tag)) return null;
    return "toggle";
  }
  if (key.key === "Home" || key.key === "End") {
    if (OWN_ENDS.has(role)) return null;
    return key.key === "Home" ? "start" : "end";
  }
  return null;
}
