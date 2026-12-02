export interface RegisterSwHandlers {
  onNeedRefresh: () => void;
  /**
   * Called when a waiting worker takes control. Without this, vite-plugin-pwa reloads
   * every tab that saw the update — including tabs that chose Later.
   */
  onNeedReload: () => void;
  onOfflineReady?: () => void;
}

/** Asks the waiting worker to activate. Reload is owned by `onNeedReload` / the tab. */
export type SwUpdater = (reloadPage?: boolean) => Promise<void>;

/**
 * Registers the production service worker (prompt mode). Dev keeps the worker off
 * (`devOptions.enabled: false` in the Vite PWA plugin), so this is a no-op there.
 */
export async function registerServiceWorker(handlers: RegisterSwHandlers): Promise<SwUpdater | null> {
  if (import.meta.env.DEV) return null;
  try {
    const { registerSW } = await import("virtual:pwa-register");
    return registerSW({
      immediate: true,
      onNeedRefresh: handlers.onNeedRefresh,
      onNeedReload: handlers.onNeedReload,
      onOfflineReady: handlers.onOfflineReady,
    });
  } catch {
    return null;
  }
}
