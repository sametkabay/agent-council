import type { ReactNode } from "react";
import { cx } from "./cx.ts";

export type BadgeTone = "neutral" | "success" | "warning" | "danger" | "accent";

/** A 22 px status chip. The text always says the state; colour only backs it up. */
export function Badge({ tone = "neutral", children }: { tone?: BadgeTone; children: ReactNode }) {
  return <span className={cx("badge-v2", `badge-v2--${tone}`)}>{children}</span>;
}
