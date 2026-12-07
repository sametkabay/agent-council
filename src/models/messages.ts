import { translate, type Locale, type MessageKey } from "@/i18n";
import type { ConnectionCode } from "@/providers-http";

export type MessageLocale = Locale;

/**
 * Human text for a connection code (ui-ux-v2 §4.3.2). Written from the code alone: a provider's
 * own error text is never shown, because it can echo a key. The wording lives in the dictionaries
 * as `conn_<code>` (the sentence) and `connShort_<code>` (a few words for a model row).
 */
export function connectionMessage(code: ConnectionCode, locale: MessageLocale): string {
  return translate(locale, `conn_${code}` satisfies MessageKey);
}

/** A few words for a model row: what failed, without the sentence of `connectionMessage`. */
export function connectionShort(code: ConnectionCode, locale: MessageLocale): string {
  return translate(locale, `connShort_${code}` satisfies MessageKey);
}
