import { useRef, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { cx } from "./cx.ts";
import { resolveTabKeyIndex } from "./settingsTabs.ts";

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  icon?: ReactNode;
}

/**
 * Two to four exclusive choices (WAI-ARIA radio group). One tab stop; the arrow keys move and
 * choose together, wrapping at the ends; Home and End jump. A thumb slides under the choice.
 */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
  size = "md",
}: {
  value: T;
  onChange: (value: T) => void;
  options: ReadonlyArray<SegmentedOption<T>>;
  label: string;
  size?: "sm" | "md";
}) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const selected = Math.max(0, options.findIndex((option) => option.value === value));

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const next = resolveTabKeyIndex(event, index, options.length);
    const option = next === null ? undefined : options[next];
    if (next === null || !option) return;
    event.preventDefault();
    refs.current[next]?.focus();
    onChange(option.value);
  };

  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cx("segmented", `segmented--${size}`)}
      style={{ "--seg-count": options.length, "--seg-index": selected } as CSSProperties}
    >
      <span className="segmented__thumb" aria-hidden="true" />
      {options.map((option, index) => {
        const checked = index === selected;
        return (
          <button
            key={option.value}
            ref={(el) => {
              refs.current[index] = el;
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={checked ? 0 : -1}
            className="segmented__item"
            onClick={() => onChange(option.value)}
            onKeyDown={(event) => onKeyDown(event, index)}
          >
            {option.icon ? <span className="segmented__icon" aria-hidden="true">{option.icon}</span> : null}
            <span>{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}
