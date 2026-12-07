import { useCallback, useEffect, useRef, useState } from "react";
import { isLocaleReady, loadLocale } from "@/localeLoader";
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
  const [prefs, setPrefs] = useState<Prefs>(() => loadPrefs(globalThis.localStorage));
  const prefersDark = useMediaQuery(DARK_QUERY);

  useEffect(() => {
    applyPrefs(globalThis.document.documentElement, prefs, prefersDark);
  }, [prefs, prefersDark]);

  useEffect(() => savePrefs(globalThis.localStorage, prefs), [prefs]);

  /** The language the user asked for last; a slower, older request never overrides it. */
  const wanted = useRef(prefs.locale);
  /** The language on screen now. */
  const shown = useRef(prefs.locale);
  useEffect(() => {
    shown.current = prefs.locale;
  }, [prefs.locale]);

  const update = useCallback((patch: Partial<Prefs>) => {
    const apply = (change: Partial<Prefs>) => setPrefs((current) => ({ ...current, ...change }));
    const { locale, ...rest } = patch;
    if (locale === undefined || isLocaleReady(locale)) {
      if (locale !== undefined) wanted.current = locale;
      apply(patch);
      return;
    }
    // A language whose words are not in memory yet: the rest of the patch applies now, the language
    // as soon as it has loaded (and only if it is still the one asked for).
    wanted.current = locale;
    apply(rest);
    loadLocale(locale).then(
      () => {
        if (wanted.current === locale) apply({ locale });
      },
      () => {
        // Offline and not cached: the language stays as it was.
        if (wanted.current === locale) wanted.current = shown.current;
      },
    );
  }, []);
  return { prefs, update, theme: resolveTheme(prefs.theme, prefersDark) };
}
