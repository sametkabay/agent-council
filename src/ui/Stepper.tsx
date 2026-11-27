import { Minus, Plus } from "lucide-react";
import { IconButton } from "./Button.tsx";

/**
 * A small whole-number stepper: minus, the value, plus. The buttons stop at the limits (they
 * disable, so the value never leaves `min`..`max`). The value is an `<output>`, so a change is
 * read out politely.
 */
export function Stepper({
  value,
  min,
  max,
  onChange,
  label,
  decreaseLabel,
  increaseLabel,
}: {
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  /** The name of the group, e.g. "Agents". */
  label: string;
  decreaseLabel: string;
  increaseLabel: string;
}) {
  return (
    <div role="group" aria-label={label} className="stepper">
      <IconButton
        tone="soft"
        label={decreaseLabel}
        tooltip={false}
        icon={<Minus size={18} strokeWidth={1.75} />}
        disabled={value <= min}
        onClick={() => onChange(Math.max(min, value - 1))}
      />
      <output className="stepper__value" aria-live="polite" aria-label={`${label}: ${value}`}>
        {value}
      </output>
      <IconButton
        tone="soft"
        label={increaseLabel}
        tooltip={false}
        icon={<Plus size={18} strokeWidth={1.75} />}
        disabled={value >= max}
        onClick={() => onChange(Math.min(max, value + 1))}
      />
    </div>
  );
}
