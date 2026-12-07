/**
 * The one list of interface languages. `Locale`, the picker, `prefs.ts`, the dictionaries and the
 * tests all derive from it: adding a language starts here and in `locales/`.
 */
export const LANGUAGES = [
  { code: "en", label: "English", englishName: "English", intl: "en-US" },
  { code: "tr", label: "Türkçe", englishName: "Turkish", intl: "tr-TR" },
  { code: "es", label: "Español", englishName: "Spanish", intl: "es-ES" },
  { code: "zh", label: "简体中文", englishName: "Chinese", intl: "zh-CN" },
  { code: "pt", label: "Português", englishName: "Portuguese", intl: "pt-BR" },
  { code: "fr", label: "Français", englishName: "French", intl: "fr-FR" },
  { code: "de", label: "Deutsch", englishName: "German", intl: "de-DE" },
  { code: "ja", label: "日本語", englishName: "Japanese", intl: "ja-JP" },
  { code: "ko", label: "한국어", englishName: "Korean", intl: "ko-KR" },
  { code: "ru", label: "Русский", englishName: "Russian", intl: "ru-RU" },
] as const;

export type Locale = (typeof LANGUAGES)[number]["code"];

export const LOCALES: readonly Locale[] = LANGUAGES.map((language) => language.code);

/** The language of a first visit and the fallback for anything unknown. The browser's language is never consulted. */
export const DEFAULT_LOCALE: Locale = "en";

/** `{ en: make("en"), tr: make("tr"), … }` for every language in the list. */
export function byLocale<T>(make: (locale: Locale) => T): Record<Locale, T> {
  return Object.fromEntries(LOCALES.map((locale) => [locale, make(locale)])) as Record<Locale, T>;
}

/**
 * Like `byLocale`, but each entry is read when it is asked for. The dictionaries of the other
 * languages load on demand, so a table built from them must look at the current state every time.
 */
export function lazyByLocale<T>(read: (locale: Locale) => T): Record<Locale, T> {
  const table = {} as Record<Locale, T>;
  for (const locale of LOCALES) Object.defineProperty(table, locale, { enumerable: true, get: () => read(locale) });
  return table;
}

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}

/** The BCP 47 tag `Intl` formats numbers and dates with for a UI language. */
export function intlTag(locale: Locale): string {
  return LANGUAGES.find((language) => language.code === locale)?.intl ?? "en-US";
}
