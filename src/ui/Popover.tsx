import { cloneElement, useCallback, useId, useLayoutEffect, useRef, type ReactElement, type ReactNode } from "react";
import { FloatingPanel } from "./FloatingPanel.tsx";
import type { Placement } from "./placement.ts";

type TriggerProps = {
  "aria-expanded"?: boolean;
  "aria-haspopup"?: "dialog";
  "aria-controls"?: string;
  onClick?: () => void;
};

/**
 * A small panel opened by its trigger button. Focus moves into the panel on open and back to the
 * trigger on `Esc`; a press outside closes it without taking focus.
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

  useLayoutEffect(() => {
    if (open) panelRef.current?.focus({ preventScroll: true });
  }, [open]);

  const dismiss = useCallback(
    (reason: "outside" | "escape") => {
      onOpenChange(false);
      if (reason === "escape") (anchorRef.current?.firstElementChild as HTMLElement | null)?.focus();
    },
    [onOpenChange],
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
