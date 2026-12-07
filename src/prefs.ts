import { DEFAULT_LOCALE, isLocale, type Locale } from "./i18n";
import { applyThemeColorMeta } from "./pwa/themeColor";

/** What the user picked. `system` follows the OS and is the default. */
export type Theme = "light" | "dark" | "system";
/** What the page actually wears. */
export type ResolvedTheme = "light" | "dark";
/** `reduce` turns the reduced layout on even when the OS does not ask for it. */
export type MotionPref = "system" | "reduce";

export interface Prefs {
  locale: Locale;
  theme: Theme;
  motion: MotionPref;
  /** Single-key shortcuts. Shortcuts with a modifier key always work (WCAG 2.1.4). */
  shortcuts: boolean;
  /** The inspector beside a live session: closed until the user opens it, then remembered (ui-ux-v3 §4.3). */
  inspectorOpen: boolean;
}

export const PREFS_KEY = "agent-council:prefs";

interface PrefStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** The parts of `document.documentElement` that `applyPrefs` writes. */
export interface PrefsRoot {
  lang: string;
  dataset: Record<string, string | undefined>;
}

export const DARK_QUERY = "(prefers-color-scheme: dark)";

/**
 * Language, theme, motion, shortcuts and the inspector's last pick only. No keys, no questions.
 * The language is the saved one if it is a known code, else English: the browser's language is never read.
 */
export function loadPrefs(storage: PrefStorage | undefined): Prefs {
  const fallback: Prefs = {
    locale: DEFAULT_LOCALE,
    theme: "system",
    motion: "system",
    shortcuts: true,
    inspectorOpen: false,
  };
  try {
    // Older records hold only `locale` and `theme` ("light" | "dark"); they read as they are.
    const raw = JSON.parse(storage?.getItem(PREFS_KEY) ?? "null") as Partial<Record<keyof Prefs, unknown>> | null;
    return {
      locale: isLocale(raw?.locale) ? raw.locale : fallback.locale,
      theme: raw?.theme === "light" || raw?.theme === "dark" || raw?.theme === "system" ? raw.theme : fallback.theme,
      motion: raw?.motion === "reduce" || raw?.motion === "system" ? raw.motion : fallback.motion,
      shortcuts: typeof raw?.shortcuts === "boolean" ? raw.shortcuts : fallback.shortcuts,
      inspectorOpen: typeof raw?.inspectorOpen === "boolean" ? raw.inspectorOpen : fallback.inspectorOpen,
    };
  } catch {
    return fallback;
  }
}

export function savePrefs(storage: PrefStorage | undefined, prefs: Prefs): void {
  try {
    storage?.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Private mode or a full quota: the choice just does not persist.
  }
}

/** `system` follows the OS; the other two stand as picked. */
export function resolveTheme(theme: Theme, prefersDark: boolean): ResolvedTheme {
  if (theme === "system") return prefersDark ? "dark" : "light";
  return theme;
}

/**
 * Puts the prefs on the root element. `data-theme` always holds the resolved value, so the
 * stylesheet never needs a media-query copy. `data-theme-pref` keeps what the user picked.
 * `index.html` runs the same rule before the first paint.
 */
export function applyPrefs(root: PrefsRoot, prefs: Prefs, prefersDark: boolean): ResolvedTheme {
  const resolved = resolveTheme(prefs.theme, prefersDark);
  root.dataset.theme = resolved;
  root.dataset.themePref = prefs.theme;
  root.dataset.motion = prefs.motion;
  root.lang = prefs.locale;
  if (typeof document !== "undefined") applyThemeColorMeta(document, resolved);
  return resolved;
}
