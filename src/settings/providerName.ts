import type { ProviderId } from "@/core/config";
import type { MessageKey } from "@/i18n";
import { PROVIDERS } from "@/providers-http";

/** The provider's name for a screen: the custom endpoint is named in the user's language. */
export function providerName(provider: ProviderId, t: (key: MessageKey) => string): string {
  return provider === "custom" ? t("provCustom") : PROVIDERS[provider].name;
}
