import type { ReactNode } from "react";

/** A key cap in running text or a tooltip. */
export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
}
