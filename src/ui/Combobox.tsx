import { LoaderCircle } from "lucide-react";
import { useId, useRef, useState, type KeyboardEvent } from "react";
import { cx } from "./cx.ts";
import { FieldFrame } from "./Field.tsx";
import { describedBy } from "./fieldIds.ts";
import { FloatingPanel } from "./FloatingPanel.tsx";

/** A line above the suggestions: the list is loading, or could not be loaded. Typing keeps working either way. */
export interface ComboboxStatus {
  kind: "loading" | "error";
  text: string;
}

/**
 * A text field with suggestions (editable combobox with list autocomplete, WAI-ARIA APG). Any text
 * is allowed; the list only helps. ↓ opens it and moves, ↑ moves, Enter takes the highlighted row,
 * Esc closes it (and does not reach the dialog around it), Tab leaves.
 */
export function Combobox({
  label,
  value,
  onChange,
  options,
  hint,
  error,
  status,
  placeholder,
  mono,
  id: given,
  disabled,
  listLabel,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly string[];
  hint?: string;
  error?: string;
  status?: ComboboxStatus | null;
  placeholder?: string;
  mono?: boolean;
  id?: string;
  disabled?: boolean;
  /** Accessible name of the list. Defaults to the label. */
  listLabel?: string;
}) {
  const auto = useId();
  const id = given ?? auto;
  const listId = `${id}-list`;
  const optionId = (index: number) => `${id}-opt-${index}`;
  const anchorRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  /** The list narrows to what was typed only once the user types; opened by arrow or click it shows everything. */
  const [filtering, setFiltering] = useState(false);

  const needle = value.trim().toLowerCase();
  const shown = filtering && needle !== "" ? options.filter((option) => option.toLowerCase().includes(needle)) : options;
  const visible = open && (shown.length > 0 || Boolean(status));

  const openList = (at = -1) => {
    setActive(at);
    setOpen(true);
  };
  const close = () => {
    setOpen(false);
    setActive(-1);
    setFiltering(false);
  };
  const commit = (index: number) => {
    const option = shown[index];
    if (option === undefined) return;
    onChange(option);
    close();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (disabled || event.ctrlKey || event.metaKey || event.altKey) return;
    const { key } = event;
    if (key === "ArrowDown") {
      event.preventDefault();
      if (shown.length === 0) return;
      if (!open) openList(0);
      else setActive(Math.min(shown.length - 1, active + 1));
    } else if (key === "ArrowUp" && open) {
      event.preventDefault();
      setActive(Math.max(0, active - 1));
    } else if (key === "Enter" && open && active >= 0) {
      event.preventDefault();
      commit(active);
    } else if (key === "Escape" && open) {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (key === "Tab") {
      close();
    }
  };

  const expanded = visible && shown.length > 0;
  return (
    <FieldFrame id={id} label={label} hint={hint} error={error}>
      <div ref={anchorRef} className="combobox">
        <input
          id={id}
          type="text"
          role="combobox"
          className={cx("input", mono && "input--mono", error && "input--invalid")}
          value={value}
          placeholder={placeholder}
          disabled={disabled}
          autoComplete="off"
          spellCheck={false}
          aria-autocomplete="list"
          aria-expanded={expanded}
          aria-controls={expanded ? listId : undefined}
          aria-activedescendant={expanded && active >= 0 ? optionId(active) : undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(id, hint, error)}
          onChange={(event) => {
            setFiltering(true);
            onChange(event.target.value);
            if (options.length > 0) openList(-1);
          }}
          onClick={() => {
            if (options.length > 0 && !open) openList(-1);
          }}
          onKeyDown={onKeyDown}
          onBlur={close}
        />
        <FloatingPanel anchorRef={anchorRef} open={visible} matchWidth onDismiss={close} className="combobox__panel">
          {status ? (
            <p className={cx("combobox__status", status.kind === "error" && "combobox__status--error")} role="status">
              {status.kind === "loading" ? <LoaderCircle className="spin" size={16} strokeWidth={1.75} aria-hidden="true" /> : null}
              {status.text}
            </p>
          ) : null}
          {shown.length > 0 ? (
            <ul id={listId} role="listbox" aria-label={listLabel ?? label} className="select__list">
              {shown.map((option, index) => (
                <li
                  key={option}
                  id={optionId(index)}
                  role="option"
                  aria-selected={option === value}
                  className={cx("select__option", index === active && "select__option--active")}
                  // The input keeps focus while the pointer picks a row.
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseMove={() => setActive(index)}
                  onClick={() => commit(index)}
                  lang="en"
                  translate="no"
                >
                  <span className="select__option-text">{option}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </FloatingPanel>
      </div>
    </FieldFrame>
  );
}
