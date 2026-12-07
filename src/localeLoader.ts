import { isAmbientTextLoaded, loadAmbientText } from "@/demo/ambient/script";
import { isMessagesLoaded, loadMessages, LOCALES, type Locale } from "@/i18n";

/** Whether everything a language needs on screen is in memory (its dictionary; the demo's words load with it). */
export function isLocaleReady(locale: Locale): boolean {
  return isMessagesLoaded(locale) && isAmbientTextLoaded(locale);
}

/**
 * Brings a language in: its dictionary and the home demo's words, two small chunks. Everything
 * that reads `translate` or the demo script is right the moment this resolves; `main.tsx` waits for
 * it before the first paint of a saved language, and the picker waits for it before switching.
 */
export async function loadLocale(locale: Locale): Promise<void> {
  await Promise.all([loadMessages(locale), loadAmbientText(locale)]);
}

/** All ten, for tests. */
export function loadAllLocales(): Promise<void[]> {
  return Promise.all(LOCALES.map(loadLocale));
}
