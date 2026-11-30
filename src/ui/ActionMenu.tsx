import { ChevronDown, Ellipsis } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { Button, IconButton } from "./Button.tsx";
import { cx } from "./cx.ts";
import type { Placement } from "./placement.ts";
import { Popover } from "./Popover.tsx";

export interface ActionMenuItem {
  /** The visible text. */
  label: string;
  /** A fuller accessible name when the text alone is not enough (it must contain the text). */
  ariaLabel?: string;
  icon?: ReactNode;
  onSelect: () => void;
  /** Shown but not run; `hint` says why. */
  disabled?: boolean;
  hint?: string;
  danger?: boolean;
}

/**
 * A short list of labelled actions behind one trigger (ui-ux-v3 §4.2, §4.8, §4.9): the "⋯" of a
 * History or model row, or a labelled ghost button such as "Seat shortcuts". Choosing an item closes
 * the menu first and gives the focus back to the trigger, then runs it (an action that opens a
 * dialog moves the focus on from there).
 */
export function ActionMenu({
  label,
  items,
  text,
  placement = "bottom-end",
  className,
}: {
  /** Accessible name of the trigger and of the panel. */
  label: string;
  items: readonly ActionMenuItem[];
  /** A labelled ghost trigger with a chevron instead of the "⋯" icon. */
  text?: string;
  placement?: Placement;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const trigger = text ? (
    <Button ref={triggerRef} variant="ghost" size="sm" className="action-menu__text" aria-label={label === text ? undefined : label}>
      {text}
      <ChevronDown size={16} strokeWidth={1.75} aria-hidden="true" />
    </Button>
  ) : (
    <IconButton ref={triggerRef} size="sm" label={label} tooltip={false} icon={<Ellipsis size={18} strokeWidth={1.75} />} />
  );
  return (
    <Popover open={open} onOpenChange={setOpen} label={label} placement={placement} trigger={trigger}>
      <div className={cx("action-menu", className)}>
        {items.map((item) => (
          <button
            key={item.label}
            type="button"
            className={cx("action-menu__item", item.danger && "action-menu__item--danger")}
            aria-label={item.disabled && item.hint ? `${item.label}. ${item.hint}` : item.ariaLabel}
            aria-disabled={item.disabled || undefined}
            onClick={() => {
              if (item.disabled) return;
              setOpen(false);
              // Without this the focus falls to <body> when the panel goes away (only Esc gave it back).
              triggerRef.current?.focus({ preventScroll: true });
              item.onSelect();
            }}
          >
            {item.icon ? (
              <span className="action-menu__icon" aria-hidden="true">
                {item.icon}
              </span>
            ) : null}
            <span className="action-menu__text-wrap">
              <span>{item.label}</span>
              {item.disabled && item.hint ? <span className="action-menu__hint">{item.hint}</span> : null}
            </span>
          </button>
        ))}
      </div>
    </Popover>
  );
}
