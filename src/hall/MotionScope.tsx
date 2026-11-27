import { MotionConfig } from "motion/react";
import type { ReactNode } from "react";
import { useReducedMotion } from "@/ui/reducedMotion";

/**
 * Animations follow the OS reduced-motion setting and the "Reduce" pick in Settings.
 * Lives in the lazy chunk with `motion`.
 */
export function MotionScope({ children }: { children: ReactNode }) {
  const reduce = useReducedMotion();
  return <MotionConfig reducedMotion={reduce ? "always" : "user"}>{children}</MotionConfig>;
}
