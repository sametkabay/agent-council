import { Check, ChevronDown } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { cx } from "./cx.ts";
import { FloatingPanel } from "./FloatingPanel.tsx";
import { scrollRowIntoView } from "./scrollRow.ts";
import { initialActive, isTypeaheadKey, moveActive, typeahead, type TypeaheadState } from "./listboxKeys.ts";
import { Skeleton } from "./Skeleton.tsx";

export interface ListboxOption {
  value: string;
  label: string;
  description?: string;
  disabled?: boolean;
  /** Language of the label when it differs from the page's (a language picker lists each in its own). */
  lang?: string;
}

/**
 * A single-choice select (select-only combobox, WAI-ARIA APG). Focus stays on the trigger and
 * `aria-activedescendant` names the highlighted row. Arrows, Home, End, letters, Enter, Space and
 * Esc work as in a native select; Tab accepts the highlighted row and moves on.
 */
export function Listbox({
  value,
  onChange,
  options,
  label,
  labelledBy,
  placeholder,
  id: given,
  disabled,
  invalid,
  loading,
  size = "md",
}: {
  value: string | null;
  onChange: (value: string) => void;
  options: readonly ListboxOption[];
  /** Accessible name; use `labelledBy` instead when a visible label exists. */
  label: string;
  labelledBy?: string;
  placeholder?: string;
  id?: string;
  disabled?: boolean;
  invalid?: boolean;
  /** Shows skeleton rows instead of options. */
  loading?: boolean;
  size?: "sm" | "md";
}) {
  const auto = useId();
  const id = given ?? auto;
  const listId = `${id}-list`;
  const optionId = (index: number) => `${id}-opt-${index}`;
  const anchorRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const typed = useRef<TypeaheadState>({ buffer: "", at: 0 });
  const selectedIndex = options.findIndex((option) => option.value === value);
  const selected = options[selectedIndex];

  const openList = (at?: number) => {
    setActive(at ?? initialActive(options, selectedIndex));
    setOpen(true);
  };
  const close = useCallback(() => setOpen(false), []);
  const commit = (index: number) => {
    const option = options[index];
    if (!option || option.disabled) return;
    if (option.value !== value) onChange(option.value);
    setOpen(false);
  };

  useEffect(() => {
    if (!open) return;
    const row = globalThis.document.getElementById(optionId(active));
    scrollRowIntoView(row, row?.closest<HTMLElement>(".floating") ?? null);
    // `optionId` only builds a string from `id`.
    // oxlint-disable-next-line react/exhaustive-deps
  }, [open, active]);

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const { key } = event;
    if (disabled || event.ctrlKey || event.metaKey) return;
    const navigation = key === "ArrowDown" || key === "ArrowUp" || key === "Home" || key === "End";

    if (!open) {
      if (navigation || key === "Enter" || key === " ") {
        event.preventDefault();
        const start = initialActive(options, selectedIndex);
        openList(key === "Home" || key === "End" ? moveActive(key, start, options) : start);
      } else if (isTypeaheadKey(event)) {
        const hit = typeahead(typed.current, key, Date.now(), selectedIndex, options);
        typed.current = hit.state;
        openList(hit.index);
      }
      return;
    }

    if (key === "ArrowUp" && event.altKey) {
      event.preventDefault();
      commit(active);
    } else if (navigation) {
      event.preventDefault();
      setActive(moveActive(key, active, options));
    } else if (key === "Enter" || key === " ") {
      event.preventDefault();
      commit(active);
    } else if (key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (key === "Tab") {
      commit(active);
    } else if (isTypeaheadKey(event)) {
      const hit = typeahead(typed.current, key, Date.now(), active, options);
      typed.current = hit.state;
      setActive(hit.index);
    }
  };

  return (
    <div ref={anchorRef} className={cx("select", `select--${size}`)}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        className={cx("select__trigger", invalid && "select__trigger--invalid")}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && active >= 0 ? optionId(active) : undefined}
        aria-label={labelledBy ? undefined : label}
        aria-labelledby={labelledBy}
        aria-invalid={invalid || undefined}
        disabled={disabled}
        onClick={() => {
          if (open) return close();
          // Safari does not focus a button that is pressed. The list answers `Esc` and the arrows
          // through the trigger, so the press gives it the focus (without moving the page).
          triggerRef.current?.focus({ preventScroll: true });
          openList();
        }}
        onKeyDown={onKeyDown}
      >
        <span lang={selected?.lang} className={cx("select__value", !selected && "select__value--placeholder")}>{selected?.label ?? placeholder ?? ""}</span>
        <ChevronDown className="select__chevron" size={18} strokeWidth={1.75} aria-hidden="true" />
      </button>
      <FloatingPanel anchorRef={anchorRef} open={open} matchWidth onDismiss={close} className="select__panel">
        {loading ? (
          <div id={listId} role="listbox" aria-label={label} aria-busy="true" className="select__loading">
            <Skeleton lines={3} />
          </div>
        ) : (
          <ul id={listId} role="listbox" aria-label={label} className="select__list">
            {options.map((option, index) => (
              <li
                key={option.value}
                id={optionId(index)}
                role="option"
                aria-selected={index === selectedIndex}
                aria-disabled={option.disabled || undefined}
                className={cx("select__option", index === active && "select__option--active", option.disabled && "select__option--disabled")}
                // Keep focus on the trigger while the pointer picks a row.
                onMouseDown={(event) => event.preventDefault()}
                onMouseMove={() => (option.disabled ? undefined : setActive(index))}
                onClick={() => commit(index)}
              >
                <span className="select__option-text">
                  <span lang={option.lang}>{option.label}</span>
                  {option.description ? <span className="select__option-desc">{option.description}</span> : null}
                </span>
                {index === selectedIndex ? <Check size={16} strokeWidth={1.75} aria-hidden="true" /> : null}
              </li>
            ))}
          </ul>
        )}
      </FloatingPanel>
    </div>
  );
}
