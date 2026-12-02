import { useCallback, useEffect, useRef, useState } from "react";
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

  useEffect(() => {
    let cancelled = false;
    void registerServiceWorker({
      onNeedRefresh: () => {
        if (!cancelled) setNeedRefresh(true);
      },
    }).then((update) => {
      if (!cancelled) updater.current = update;
    });
    // Visual / QA hook: `window.__acPwaShowUpdate()` raises the prompt without a real SW update.
    const host = window as Window & { __acPwaShowUpdate?: () => void };
    host.__acPwaShowUpdate = () => setNeedRefresh(true);
    return () => {
      cancelled = true;
      delete host.__acPwaShowUpdate;
    };
  }, []);

  const applyUpdate = useCallback(() => {
    setNeedRefresh(false);
    void updater.current?.(true);
  }, []);

  const dismiss = useCallback(() => setNeedRefresh(false), []);

  return { needRefresh, applyUpdate, dismiss };
}
