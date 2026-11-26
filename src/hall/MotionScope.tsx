import { MotionConfig } from "motion/react";
import type { ReactNode } from "react";

/** Animations follow the user's reduced-motion setting. Lives in the lazy chunk with `motion`. */
export function MotionScope({ children }: { children: ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}
