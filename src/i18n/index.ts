import en from "./locales/en.json";
import { lazyByLocale, type Locale } from "./languages";

export { byLocale, DEFAULT_LOCALE, intlTag, isLocale, LANGUAGES, lazyByLocale, LOCALES, type Locale } from "./languages";

/** English is the source: its keys are the `MessageKey`s every other dictionary has to carry. */
export type MessageKey = keyof typeof en;
type Messages = Record<MessageKey, string>;

/**
 * One JSON dictionary per language (`locales/<code>.json`). English ships in the main bundle; the
 * other nine are separate chunks that load when their language is picked (`loadMessages`), so a
 * visitor downloads one language, not ten. A key missing from a language fails the type check here;
 * `i18n.test.ts` also checks that no value is empty, that `{placeholders}` match English and that
 * nothing was left in English.
 */
const LOADERS: Record<Locale, () => Promise<{ default: Messages }>> = {
  en: () => Promise.resolve({ default: en }),
  tr: () => import("./locales/tr.json"),
  es: () => import("./locales/es.json"),
  zh: () => import("./locales/zh.json"),
  pt: () => import("./locales/pt.json"),
  fr: () => import("./locales/fr.json"),
  de: () => import("./locales/de.json"),
  ja: () => import("./locales/ja.json"),
  ko: () => import("./locales/ko.json"),
  ru: () => import("./locales/ru.json"),
};

const loaded: Partial<Record<Locale, Messages>> = { en };

/** Whether `locale`'s words are in memory. Until they are, `messages[locale]` and `translate` read English. */
export function isMessagesLoaded(locale: Locale): boolean {
  return loaded[locale] !== undefined;
}

/** Fetches a language's dictionary once. Resolves at once for English and for a language already loaded. */
export async function loadMessages(locale: Locale): Promise<void> {
  if (loaded[locale]) return;
  loaded[locale] = (await LOADERS[locale]()).default;
}

/** Every language's dictionary; a language that has not loaded reads as English. */
export const messages: Record<Locale, Messages> = lazyByLocale((locale) => loaded[locale] ?? en);

/** `format("Seat {n}", { n: 2 })` → "Seat 2". Unknown names stay as written. */
export function format(template: string, vars: Record<string, string | number> = {}): string {
  return template.replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in vars ? String(vars[name]) : whole,
  );
}

export function translate(
  locale: Locale,
  key: MessageKey,
  vars?: Record<string, string | number>,
): string {
  return format(messages[locale][key], vars);
}
