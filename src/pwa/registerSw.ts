export interface RegisterSwHandlers {
  onNeedRefresh: () => void;
  onOfflineReady?: () => void;
}

/** Reloads once the waiting worker takes control. `true` applies the update now. */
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
      onOfflineReady: handlers.onOfflineReady,
    });
  } catch {
    return null;
  }
}
