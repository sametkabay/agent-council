import type { ReactNode } from "react";

/** A key cap in running text or a tooltip. */
export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return <kbd className={className ? `kbd ${className}` : "kbd"}>{children}</kbd>;
}
