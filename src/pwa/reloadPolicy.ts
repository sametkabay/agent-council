/**
 * When a waiting service worker takes control, vite-plugin-pwa would reload every
 * client that saw the update. We only reload the tab that asked for it; others keep
 * (or regain) the update prompt and reload themselves later.
 */
export function decideControllingReload(reloadRequestedByThisTab: boolean): "reload" | "prompt" {
  return reloadRequestedByThisTab ? "reload" : "prompt";
}

/**
 * After another tab activated the worker, skipWaiting is a no-op here — Reload must
 * still refresh this document so it picks up the new shell.
 */
export function decideApplyUpdate(alreadyActivated: boolean): "reload-now" | "skip-waiting" {
  return alreadyActivated ? "reload-now" : "skip-waiting";
}
