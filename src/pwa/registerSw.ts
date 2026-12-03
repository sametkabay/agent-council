export interface RegisterSwHandlers {
  onNeedRefresh: () => void;
  /**
   * Passed through so vite-plugin-pwa does not fall back to `location.reload()`.
   * Reload / prompt after activation is owned by our `controllerchange` listener
   * (`usePwaUpdate`): the plugin's `isUpdate` flag is wrong on a first visit.
   */
  onNeedReload: () => void;
  onOfflineReady?: () => void;
}

/** Asks the waiting worker to activate. Document reload is owned by the tab. */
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
