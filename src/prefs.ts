import type { Locale } from "./i18n";

export type Theme = "light" | "dark";

export interface Prefs {
  locale: Locale;
  theme: Theme;
}

const KEY = "agent-council:prefs";

interface PrefStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** Language and theme only. No keys, no questions. */
export function loadPrefs(storage: PrefStorage | undefined, navigatorLanguage: string): Prefs {
  const fallback: Prefs = {
    locale: navigatorLanguage.toLowerCase().startsWith("tr") ? "tr" : "en",
    theme: "dark",
  };
  try {
    const raw = JSON.parse(storage?.getItem(KEY) ?? "null") as Partial<Prefs> | null;
    return {
      locale: raw?.locale === "tr" || raw?.locale === "en" ? raw.locale : fallback.locale,
      theme: raw?.theme === "light" || raw?.theme === "dark" ? raw.theme : fallback.theme,
    };
  } catch {
    return fallback;
  }
}

export function savePrefs(storage: PrefStorage | undefined, prefs: Prefs): void {
  try {
    storage?.setItem(KEY, JSON.stringify(prefs));
  } catch {
    // Private mode or a full quota: the choice just does not persist.
  }
}
