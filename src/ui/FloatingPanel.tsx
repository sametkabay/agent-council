import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { cx } from "./cx.ts";
import { placePanel, type Placed, type Placement } from "./placement.ts";
import { topOverlay } from "./toastContext.ts";

/**
 * A panel fixed next to an anchor. It dismisses on a press outside, on resize and when the page
 * scrolls behind it, that is when a scroll moved the anchor away from the panel. `Esc` inside it
 * dismisses too. Shared by `Popover`, `Listbox` and `Combobox`.
 *
 * The panel is rendered at the end of `<body>`, or inside the modal that is open. Where it was
 * declared it would sit inside the `backdrop-filter` of a glass surface, and a `backdrop-filter`
 * makes `position: fixed` descendants relative to that surface in WebKit: the panel then scrolled
 * with the page and sat away from its anchor, and the first press at the end of the page closed
 * it (AGE-96).
 */
export function FloatingPanel({
  anchorRef,
  open,
  placement = "bottom-start",
  matchWidth,
  onDismiss,
  onPlaced,
  onPanelKeyDown,
  className,
  panelRef: givenRef,
  children,
  ...aria
}: {
  anchorRef: RefObject<HTMLElement | null>;
  open: boolean;
  placement?: Placement;
  /** At least as wide as the anchor (a select list). */
  matchWidth?: boolean;
  onDismiss: (reason: "outside" | "escape") => void;
  /** Called once the panel has its place and is visible, the first moment it can take focus. */
  onPlaced?: () => void;
  /** Keys other than `Esc`, which the panel handles itself. */
  onPanelKeyDown?: (event: KeyboardEvent) => void;
  className?: string;
  panelRef?: RefObject<HTMLDivElement | null>;
  children: ReactNode;
  role?: string;
  id?: string;
  tabIndex?: number;
  "aria-label"?: string;
}) {
  const ownRef = useRef<HTMLDivElement>(null);
  const panelRef = givenRef ?? ownRef;
  const [placed, setPlaced] = useState<(Placed & { minWidth: number | undefined }) | null>(null);

  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    const panel = panelRef.current;
    if (!open || !anchor || !panel) {
      setPlaced(null);
      return;
    }
    const rect = anchor.getBoundingClientRect();
    const minWidth = matchWidth ? rect.width : undefined;
    setPlaced({
      ...placePanel(
        rect,
        { width: Math.max(panel.offsetWidth, minWidth ?? 0), height: panel.scrollHeight },
        { width: globalThis.innerWidth, height: globalThis.innerHeight },
        placement,
      ),
      minWidth,
    });
  }, [open, anchorRef, panelRef, placement, matchWidth]);

  const placedRef = useRef(onPlaced);
  useLayoutEffect(() => {
    placedRef.current = onPlaced;
  });
  const isPlaced = placed !== null;
  // The panel is `visibility: hidden` until it is placed, and a hidden element takes no focus.
  // This runs in the commit that makes it visible.
  useLayoutEffect(() => {
    if (open && isPlaced) placedRef.current?.();
  }, [open, isPlaced]);

  useLayoutEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      const target = event.target as Node | null;
      if (target && (panelRef.current?.contains(target) || anchorRef.current?.contains(target))) return;
      onDismiss("outside");
    };
    // Where the anchor stood when the panel opened. A scroll event can arrive after the press that
    // opened the panel even though the scroll came first (the event waits for the next frame), and
    // scroll anchoring scrolls the page without moving anything on screen. Neither moves the anchor,
    // so neither closes the panel (AGE-94).
    const start = anchorRef.current?.getBoundingClientRect();
    const scrolled = (event: Event) => {
      if (event.target instanceof Node && panelRef.current?.contains(event.target)) return;
      const now = anchorRef.current?.getBoundingClientRect();
      if (start && now && Math.abs(now.top - start.top) < 1 && Math.abs(now.left - start.left) < 1) return;
      onDismiss("outside");
    };
    const resized = () => onDismiss("outside");
    globalThis.document.addEventListener("pointerdown", outside, true);
    globalThis.addEventListener("scroll", scrolled, true);
    globalThis.addEventListener("resize", resized);
    return () => {
      globalThis.document.removeEventListener("pointerdown", outside, true);
      globalThis.removeEventListener("scroll", scrolled, true);
      globalThis.removeEventListener("resize", resized);
    };
  }, [open, onDismiss, anchorRef, panelRef]);

  if (!open) return null;

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape") {
      onPanelKeyDown?.(event);
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    onDismiss("escape");
  };

  return createPortal(
    <div
      ref={panelRef}
      className={cx("floating", className)}
      style={{
        top: placed?.top ?? 0,
        left: placed?.left ?? 0,
        maxHeight: placed?.maxHeight,
        minWidth: placed?.minWidth,
        visibility: placed ? "visible" : "hidden",
      }}
      data-side={placed?.side}
      onKeyDown={onKeyDown}
      {...aria}
    >
      {children}
    </div>,
    topOverlay() ?? globalThis.document.body,
  );
}
