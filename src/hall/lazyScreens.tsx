import { lazy, type ComponentProps } from "react";
import type { CouncilHall as CouncilHallComponent } from "./CouncilHall";
import type { ReplayView as ReplayViewComponent } from "@/replay/ReplayView";
import type { ResultScreen as ResultScreenComponent } from "./ResultScreen";

/**
 * The hall and the result screen carry the animation library and the Markdown renderer. They are
 * loaded on demand, so the setup form is not held back by about 400 kB it does not draw yet.
 * Each chunk brings its own `MotionConfig`, which keeps `prefers-reduced-motion` honoured.
 *
 * A failed dynamic import must reject (never resolve to a hollow module): `vite:preloadError`
 * must not be `preventDefault`'d, or `lazy` receives `undefined` and the tree blanks.
 */
function requireExport<T>(value: T | undefined, name: string): T {
  if (value == null) throw new Error(`Failed to load ${name}`);
  return value;
}

export const LazyCouncilHall = lazy(async () => {
  const [{ CouncilHall }, { MotionScope }] = await Promise.all([import("./CouncilHall"), import("./MotionScope")]);
  const Hall = requireExport(CouncilHall, "CouncilHall");
  const Scope = requireExport(MotionScope, "MotionScope");
  return {
    default: (props: ComponentProps<typeof CouncilHallComponent>) => (
      <Scope>
        <Hall {...props} />
      </Scope>
    ),
  };
});

export const LazyResultScreen = lazy(async () => {
  const [{ ResultScreen }, { MotionScope }] = await Promise.all([import("./ResultScreen"), import("./MotionScope")]);
  const Screen = requireExport(ResultScreen, "ResultScreen");
  const Scope = requireExport(MotionScope, "MotionScope");
  return {
    default: (props: ComponentProps<typeof ResultScreenComponent>) => (
      <Scope>
        <Screen {...props} />
      </Scope>
    ),
  };
});

/** The shell for a live run and for every replay: hall, toolbar and inspector in one chunk. */
export const LazyReplayView = lazy(async () => {
  const [{ ReplayView }, { MotionScope }] = await Promise.all([import("@/replay/ReplayView"), import("./MotionScope")]);
  const View = requireExport(ReplayView, "ReplayView");
  const Scope = requireExport(MotionScope, "MotionScope");
  return {
    default: (props: ComponentProps<typeof ReplayViewComponent>) => (
      <Scope>
        <View {...props} />
      </Scope>
    ),
  };
});
