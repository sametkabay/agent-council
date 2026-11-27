import type { InputHTMLAttributes, ReactNode } from "react";

/** A native checkbox with a visible label. */
export function Checkbox({
  label,
  ...rest
}: { label: ReactNode } & Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "children">) {
  return (
    <label className="check-v2">
      <input type="checkbox" {...rest} />
      <span>{label}</span>
    </label>
  );
}
