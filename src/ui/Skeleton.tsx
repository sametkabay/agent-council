import { cx } from "./cx.ts";

/** A loading placeholder. Hidden from assistive tech; the owner announces "loading" itself. */
export function Skeleton({ variant = "line", lines = 1 }: { variant?: "line" | "card"; lines?: number }) {
  if (variant === "card") return <div className="skeleton skeleton--card" aria-hidden="true" />;
  return (
    <div aria-hidden="true">
      {Array.from({ length: Math.max(1, lines) }, (_, i) => (
        <div key={i} className={cx("skeleton", "skeleton--line", i === lines - 1 && lines > 1 && "skeleton--short")} />
      ))}
    </div>
  );
}
