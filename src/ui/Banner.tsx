import { CircleAlert, Info, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { cx } from "./cx.ts";

export type BannerTone = "info" | "warning" | "danger";

const ICONS = { info: Info, warning: TriangleAlert, danger: CircleAlert } as const;

/** A tinted strip with an icon, so a state never rests on colour alone. Danger announces itself. */
export function Banner({
  tone = "info",
  title,
  children,
  action,
  role,
}: {
  tone?: BannerTone;
  title?: string;
  children?: ReactNode;
  action?: ReactNode;
  role?: "alert" | "status";
}) {
  const Icon = ICONS[tone];
  return (
    <div className={cx("banner", `banner--${tone}`)} role={role ?? (tone === "danger" ? "alert" : undefined)}>
      <Icon className="banner__icon" size={18} strokeWidth={1.75} aria-hidden="true" />
      <div className="banner__body">
        {title ? <strong className="banner__title">{title}</strong> : null}
        {children ? <div className="banner__text">{children}</div> : null}
      </div>
      {action ? <div className="banner__action">{action}</div> : null}
    </div>
  );
}
