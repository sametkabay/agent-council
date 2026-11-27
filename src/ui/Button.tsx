import { LoaderCircle } from "lucide-react";
import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";
import { cx } from "./cx.ts";
import { Tooltip } from "./Tooltip.tsx";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "lg";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: ReactNode;
  /** The spinner replaces the icon, the text stays, the width does not jump, clicks are ignored. */
  loading?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

export function Button({ variant = "secondary", size = "md", icon, loading, className, children, onClick, type = "button", ref, ...rest }: ButtonProps) {
  return (
    <button
      ref={ref}
      type={type}
      className={cx("btn", `btn--${variant}`, `btn--${size}`, className)}
      aria-busy={loading || undefined}
      onClick={(event) => {
        if (loading) return;
        onClick?.(event);
      }}
      {...rest}
    >
      {loading ? <LoaderCircle className="btn__icon spin" size={18} strokeWidth={1.75} aria-hidden="true" /> : icon ? <span className="btn__icon" aria-hidden="true">{icon}</span> : null}
      {children !== undefined ? <span className="btn__label">{children}</span> : null}
    </button>
  );
}

interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children" | "aria-label"> {
  /** Accessible name and, unless `tooltip` is false, the hover hint. */
  label: string;
  icon: ReactNode;
  size?: "sm" | "md";
  tone?: "ghost" | "soft";
  loading?: boolean;
  tooltip?: boolean;
  tooltipAlign?: "center" | "start" | "end";
  ref?: Ref<HTMLButtonElement>;
}

export function IconButton({ label, icon, size = "md", tone = "ghost", loading, tooltip = true, tooltipAlign, className, onClick, type = "button", ref, ...rest }: IconButtonProps) {
  const button = (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      aria-busy={loading || undefined}
      className={cx("icon-btn", `icon-btn--${tone}`, `icon-btn--${size}`, className)}
      onClick={(event) => {
        if (loading) return;
        onClick?.(event);
      }}
      {...rest}
    >
      {loading ? <LoaderCircle className="spin" size={20} strokeWidth={1.75} aria-hidden="true" /> : icon}
    </button>
  );
  return tooltip ? (
    <Tooltip label={label} describe={false} {...(tooltipAlign ? { align: tooltipAlign } : {})}>
      {button}
    </Tooltip>
  ) : (
    button
  );
}
