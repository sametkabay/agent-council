import { useEffect, useState } from "react";

/**
 * The home screen's modes (ui-ux-v2 §3.1). The mode answers one question: is there at least one
 * model in the library? It does not ask whether a key is at hand: a key lives for one tab, and a
 * user who opens a new tab must not fall back to a demo as if the models were gone.
 *
 * - `loading`: the library is still being read; nothing is drawn, so nothing flashes.
 * - `ambient`: no model; the demo loops without end.
 * - `ambient-once`: a model exists and the user asked to watch the demo; it plays one pass, then `ready`.
 * - `ready`: a model exists; the screen asks the question.
 */
export type HomeMode = "loading" | "ambient" | "ambient-once" | "ready";

export function resolveHomeMode({ libraryReady, modelCount, watching }: { libraryReady: boolean; modelCount: number; watching: boolean }): HomeMode {
  if (!libraryReady) return "loading";
  if (modelCount === 0) return "ambient";
  return watching ? "ambient-once" : "ready";
}

/** The demo fades out over this when the first model is saved (§3.2: 900 ms, not at the end of the loop). */
export const AMBIENT_EXIT_MS = 900;
/** The composer slides in over this. */
export const READY_ENTER_MS = 360;

export interface AmbientExit {
  /** The demo is fading out and the ready screen is sliding in: the first model was just saved. */
  leaving: boolean;
}

/**
 * Notices the move from the endless demo to `ready` (the first model) and holds `leaving` for the
 * length of the fade. A load straight into `ready` is not a move, so it plays no entrance. The
 * flag is set in the same render as the mode, so there is no frame without the fading demo.
 */
export function useAmbientExit(mode: HomeMode): AmbientExit {
  const [seen, setSeen] = useState({ mode, leaving: false });
  let leaving = seen.leaving;
  if (seen.mode !== mode) {
    leaving = seen.mode === "ambient" && mode === "ready";
    setSeen({ mode, leaving });
  }

  useEffect(() => {
    if (!leaving) return undefined;
    const timer = setTimeout(() => setSeen((now) => ({ ...now, leaving: false })), AMBIENT_EXIT_MS);
    return () => clearTimeout(timer);
  }, [leaving, mode]);

  return { leaving };
}
