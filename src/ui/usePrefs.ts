import { useCallback, useEffect, useState } from "react";
import { applyPrefs, DARK_QUERY, loadPrefs, resolveTheme, savePrefs, type Prefs, type ResolvedTheme } from "@/prefs";
import { useMediaQuery } from "./useMediaQuery.ts";

export interface UsePrefs {
  prefs: Prefs;
  /** Changes some fields. The page updates at once and the choice is saved. */
  update: (patch: Partial<Prefs>) => void;
  /** What the page wears now: "system" already resolved from the OS. */
  theme: ResolvedTheme;
}

/**
 * Owns the user's preferences and keeps `<html>` in step with them: `data-theme` (resolved),
 * `data-theme-pref`, `data-motion` and `lang`. With the "system" theme it follows the OS live,
 * with no reload.
 */
export function usePrefs(): UsePrefs {
  const [prefs, setPrefs] = useState<Prefs>(() => loadPrefs(globalThis.localStorage, globalThis.navigator?.language ?? "en"));
  const prefersDark = useMediaQuery(DARK_QUERY);

  useEffect(() => {
    applyPrefs(globalThis.document.documentElement, prefs, prefersDark);
  }, [prefs, prefersDark]);

  useEffect(() => savePrefs(globalThis.localStorage, prefs), [prefs]);

  const update = useCallback((patch: Partial<Prefs>) => setPrefs((current) => ({ ...current, ...patch })), []);
  return { prefs, update, theme: resolveTheme(prefs.theme, prefersDark) };
}
