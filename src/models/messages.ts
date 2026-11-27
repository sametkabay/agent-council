import type { ConnectionCode } from "@/providers-http";

export type MessageLocale = "en" | "tr";

const MESSAGES: Record<ConnectionCode, Record<MessageLocale, string>> = {
  auth: {
    en: "The key is invalid or has no access to this model.",
    tr: "Anahtar geçersiz ya da bu modele izni yok.",
  },
  not_found: {
    en: "Model or address not found. Check the model id and the base URL.",
    tr: "Model ya da adres bulunamadı. Model id'yi ve base URL'yi kontrol et.",
  },
  rate_limit: {
    en: "Rate or quota limit. Try again in a moment.",
    tr: "Hız ya da kota sınırı. Biraz sonra yeniden dene.",
  },
  server: {
    en: "The provider is not responding right now.",
    tr: "Sağlayıcı şu an yanıt vermiyor.",
  },
  bad_request: {
    en: "The provider refused the request. Check the model id.",
    tr: "Sağlayıcı isteği reddetti. Model id'yi kontrol et.",
  },
  network: {
    en: "Could not reach it from the browser. The provider may not allow browser requests (CORS). Try OpenRouter or your own proxy.",
    tr: "Tarayıcıdan erişilemedi. Sağlayıcı tarayıcı isteklerine izin vermiyor olabilir (CORS). OpenRouter ya da kendi proxy'ni dene.",
  },
  local_unreachable: {
    en: "Could not reach the local server. Is it running? For Ollama, add this site's address to OLLAMA_ORIGINS. If the browser asks for local network access, allow it.",
    tr: "Yerel sunucuya ulaşılamadı. Çalışıyor mu? Ollama için bu sitenin adresini OLLAMA_ORIGINS değişkenine ekle. Tarayıcı yerel ağ izni sorarsa izin ver.",
  },
  timeout: { en: "No answer (20 s).", tr: "Yanıt gelmedi (20 sn)." },
  bad_response: {
    en: "The reply was not understood. Is the base URL right?",
    tr: "Yanıt anlaşılamadı. Base URL doğru mu?",
  },
  no_key: { en: "There is no API key.", tr: "API anahtarı yok." },
  no_base_url: { en: "A base URL is needed.", tr: "Base URL gerekli." },
  aborted: { en: "Cancelled.", tr: "İptal edildi." },
};

/**
 * Human text for a connection code (ui-ux-v2 §4.3.2). Written from the code alone: a provider's
 * own error text is never shown, because it can echo a key.
 */
export function connectionMessage(code: ConnectionCode, locale: MessageLocale): string {
  return MESSAGES[code][locale];
}
