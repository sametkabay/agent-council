import { lazy, type ComponentProps } from "react";
import type { CouncilHall as CouncilHallComponent } from "./CouncilHall";
import type { ReplayView as ReplayViewComponent } from "@/replay/ReplayView";
import type { ResultScreen as ResultScreenComponent } from "./ResultScreen";

/**
 * The hall and the result screen carry the animation library and the Markdown renderer. They are
 * loaded on demand, so the setup form is not held back by about 400 kB it does not draw yet.
 * Each chunk brings its own `MotionConfig`, which keeps `prefers-reduced-motion` honoured.
 */
export const LazyCouncilHall = lazy(async () => {
  const [{ CouncilHall }, { MotionScope }] = await Promise.all([import("./CouncilHall"), import("./MotionScope")]);
  return {
    default: (props: ComponentProps<typeof CouncilHallComponent>) => (
      <MotionScope>
        <CouncilHall {...props} />
      </MotionScope>
    ),
  };
});

export const LazyResultScreen = lazy(async () => {
  const [{ ResultScreen }, { MotionScope }] = await Promise.all([import("./ResultScreen"), import("./MotionScope")]);
  return {
    default: (props: ComponentProps<typeof ResultScreenComponent>) => (
      <MotionScope>
        <ResultScreen {...props} />
      </MotionScope>
    ),
  };
});

/** The shell for a live run and for every replay: hall, toolbar and inspector in one chunk. */
export const LazyReplayView = lazy(async () => {
  const [{ ReplayView }, { MotionScope }] = await Promise.all([import("@/replay/ReplayView"), import("./MotionScope")]);
  return {
    default: (props: ComponentProps<typeof ReplayViewComponent>) => (
      <MotionScope>
        <ReplayView {...props} />
      </MotionScope>
    ),
  };
});
