import { useCallback, useEffect, useRef, useState } from "react";
import { decideApplyUpdate, decideControllingReload } from "./reloadPolicy.ts";
import { registerServiceWorker, type SwUpdater } from "./registerSw.ts";

export interface PwaUpdate {
  needRefresh: boolean;
  applyUpdate: () => void;
  dismiss: () => void;
}

/** Wires `virtual:pwa-register` (prompt) into React state for the update banner. */
export function usePwaUpdate(): PwaUpdate {
  const [needRefresh, setNeedRefresh] = useState(false);
  const updater = useRef<SwUpdater | null>(null);
  /** This tab's Reload button was pressed; `onNeedReload` may reload the document. */
  const reloadRequested = useRef(false);
  /** Another tab already activated the worker; Reload only needs `location.reload()`. */
  const alreadyActivated = useRef(false);

  useEffect(() => {
    let cancelled = false;

    const showPrompt = () => {
      if (!cancelled) setNeedRefresh(true);
    };

    const onControlling = () => {
      if (cancelled) return;
      if (decideControllingReload(reloadRequested.current) === "reload") {
        window.location.reload();
        return;
      }
      // Another tab activated the build. Keep (or restore) the prompt so this tab
      // can still Reload once the user is ready.
      alreadyActivated.current = true;
      showPrompt();
    };

    void registerServiceWorker({
      onNeedRefresh: showPrompt,
      onNeedReload: onControlling,
    }).then((update) => {
      if (!cancelled) updater.current = update;
    });

    // Stale chunk after another tab's update cleaned the old precache: surface the
    // prompt instead of a blank screen or an uncaught preload error.
    const onPreloadError = (event: Event) => {
      event.preventDefault();
      alreadyActivated.current = true;
      showPrompt();
    };
    window.addEventListener("vite:preloadError", onPreloadError);

    return () => {
      cancelled = true;
      window.removeEventListener("vite:preloadError", onPreloadError);
    };
  }, []);

  const applyUpdate = useCallback(() => {
    if (decideApplyUpdate(alreadyActivated.current) === "reload-now") {
      window.location.reload();
      return;
    }
    reloadRequested.current = true;
    setNeedRefresh(false);
    void updater.current?.(true);
  }, []);

  const dismiss = useCallback(() => setNeedRefresh(false), []);

  return { needRefresh, applyUpdate, dismiss };
}
