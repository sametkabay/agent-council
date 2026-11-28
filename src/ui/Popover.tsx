import { cloneElement, useCallback, useId, useRef, type KeyboardEvent, type ReactElement, type ReactNode } from "react";
import { FloatingPanel } from "./FloatingPanel.tsx";
import type { Placement } from "./placement.ts";

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]';

type TriggerProps = {
  "aria-expanded"?: boolean;
  "aria-haspopup"?: "dialog";
  "aria-controls"?: string;
  onClick?: () => void;
};

/**
 * A small panel opened by its trigger button. Focus moves into the panel once it is placed and
 * visible (to the element marked `data-autofocus`, else to the panel). `Esc`, and `Tab` or
 * `Shift+Tab` out of the panel, close it and give the focus back to the trigger; a press outside
 * closes it without taking focus.
 */
export function Popover({
  open,
  onOpenChange,
  trigger,
  label,
  placement = "bottom-start",
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trigger: ReactElement<TriggerProps>;
  /** Accessible name of the panel. */
  label: string;
  placement?: Placement;
  children: ReactNode;
}) {
  const id = useId();
  const anchorRef = useRef<HTMLSpanElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const dismiss = useCallback(
    (reason: "outside" | "escape") => {
      onOpenChange(false);
      if (reason === "escape") (anchorRef.current?.firstElementChild as HTMLElement | null)?.focus();
    },
    [onOpenChange],
  );

  const focusIn = useCallback(() => {
    const panel = panelRef.current;
    const target = panel?.querySelector<HTMLElement>("[data-autofocus]") ?? panel;
    target?.focus({ preventScroll: true });
  }, []);

  const onPanelKeyDown = useCallback(
    (event: KeyboardEvent) => {
      if (event.key !== "Tab" || event.ctrlKey || event.metaKey || event.altKey) return;
      const panel = panelRef.current;
      if (!panel) return;
      const stops = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.tabIndex >= 0);
      const active = globalThis.document.activeElement as HTMLElement | null;
      const at = active ? stops.indexOf(active) : -1;
      // The focus moves here, not by the browser: Safari leaves buttons out of the Tab order, and a
      // Tab that walked on from a panel at the end of <body> would land on the top of the page.
      const next = at === -1 ? (event.shiftKey ? undefined : stops[0]) : stops[at + (event.shiftKey ? -1 : 1)];
      event.preventDefault();
      if (next) next.focus({ preventScroll: true });
      else dismiss("escape");
    },
    [dismiss],
  );

  return (
    <>
      <span ref={anchorRef} className="popover-anchor">
        {cloneElement(trigger, {
          "aria-expanded": open,
          "aria-haspopup": "dialog",
          "aria-controls": open ? id : undefined,
          onClick: () => onOpenChange(!open),
        })}
      </span>
      <FloatingPanel
        anchorRef={anchorRef}
        panelRef={panelRef}
        open={open}
        placement={placement}
        onDismiss={dismiss}
        onPlaced={focusIn}
        onPanelKeyDown={onPanelKeyDown}
        className="popover"
        role="dialog"
        id={id}
        tabIndex={-1}
        aria-label={label}
      >
        {children}
      </FloatingPanel>
    </>
  );
}
