import { useSyncExternalStore } from "react";

const QUERY = "(prefers-reduced-motion: reduce)";

/** The user picked "Reduce" in Settings → General. `prefs.applyPrefs` writes `data-motion`. */
export function pickedReducedMotion(): boolean {
  return globalThis.document?.documentElement.dataset.motion === "reduce";
}

/** Reduced layout is on: the OS asks for it, or the user picked "Reduce". */
export function isReducedMotion(): boolean {
  return pickedReducedMotion() || (globalThis.matchMedia?.(QUERY).matches ?? false);
}

/** Calls `onChange` when the OS setting or the in-app pick changes. Returns the unsubscribe. */
export function subscribeReducedMotion(onChange: () => void): () => void {
  const media = globalThis.matchMedia?.(QUERY);
  media?.addEventListener("change", onChange);
  const root = globalThis.document?.documentElement;
  const observer = root && typeof MutationObserver === "function" ? new MutationObserver(onChange) : null;
  if (root) observer?.observe(root, { attributes: true, attributeFilter: ["data-motion"] });
  return () => {
    media?.removeEventListener("change", onChange);
    observer?.disconnect();
  };
}

export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReducedMotion, isReducedMotion, () => false);
}
