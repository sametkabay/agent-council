import { cloneElement, useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactElement } from "react";
import { cx } from "./cx.ts";

const DELAY_MS = 300;

/**
 * A text hint on hover and keyboard focus, after 300 ms. `Esc` dismisses it. With `describe` the
 * child gets `aria-describedby`; leave it off when the child already carries the same text as its
 * accessible name (an icon button).
 */
export function Tooltip({
  label,
  children,
  align = "center",
  describe = true,
}: {
  label: string;
  children: ReactElement<{ "aria-describedby"?: string }>;
  align?: "center" | "start" | "end";
  describe?: boolean;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clear = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  const show = useCallback(() => {
    clear();
    timer.current = setTimeout(() => setOpen(true), DELAY_MS);
  }, [clear]);
  const hide = useCallback(() => {
    clear();
    setOpen(false);
  }, [clear]);
  useEffect(() => clear, [clear]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || !open) return;
    // Only the hint closes; a surrounding dialog keeps its own Esc for the next press.
    event.preventDefault();
    event.stopPropagation();
    hide();
  };

  return (
    // The wrapper only relays pointer and focus events from the child, which stays the control.
    <span
      className="tooltip-wrap"
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={(event) => {
        // A mouse click focuses the control too; the hint is for keyboard users and hover.
        if (event.target.matches?.(":focus-visible")) show();
      }}
      onBlur={hide}
      onKeyDown={onKeyDown}
    >
      {describe && open ? cloneElement(children, { "aria-describedby": id }) : children}
      {open ? (
        <span id={id} role="tooltip" className={cx("tooltip", `tooltip--${align}`)}>
          {label}
        </span>
      ) : null}
    </span>
  );
}
