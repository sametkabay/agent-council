import type { AuthMode, ProviderId } from "@/core/config";
import { PROVIDER_IDS } from "@/core/config";

/**
 * How a provider is spoken to. Four request shapes cover every provider; a provider that is not
 * OpenAI, Anthropic or Gemini speaks `openai-compatible`.
 */
export type WireFamily = "openai" | "anthropic" | "gemini" | "openai-compatible";

/**
 * What the app may know about a provider. There is deliberately no model field: the user types
 * the model, and no model is ever suggested or preselected.
 */
export interface ProviderInfo {
  id: ProviderId;
  name: string;
  /** Two letters for the neutral badge. Empty for the custom endpoint, which gets an icon. */
  monogram: string;
  family: WireFamily;
  /** Empty for `custom`: the user names it. */
  baseUrl: string;
  /**
   * Where the key goes. For `openai-compatible` this is the whole story; Anthropic (`x-api-key`)
   * and Gemini (`x-goog-api-key`) keep their own header inside their family.
   */
  auth: AuthMode;
  /** The provider answers `GET {base}/models`, so "fetch models" works. */
  listsModels: boolean;
  /** CORS from a browser is not verified yet (ui-ux-v2 §4.3.2). Shown as a badge, never hidden. */
  experimental: boolean;
  /** The user supplies the base URL, the auth mode and extra headers. */
  custom: boolean;
}

function info(
  id: ProviderId,
  name: string,
  monogram: string,
  family: WireFamily,
  baseUrl: string,
  more: Partial<Pick<ProviderInfo, "auth" | "listsModels" | "experimental" | "custom">> = {},
): ProviderInfo {
  return {
    id,
    name,
    monogram,
    family,
    baseUrl,
    auth: more.auth ?? "bearer",
    listsModels: more.listsModels ?? true,
    experimental: more.experimental ?? false,
    custom: more.custom ?? false,
  };
}

export const PROVIDERS: Readonly<Record<ProviderId, ProviderInfo>> = {
  openai: info("openai", "OpenAI", "OA", "openai", "https://api.openai.com/v1"),
  anthropic: info("anthropic", "Anthropic", "AN", "anthropic", "https://api.anthropic.com", {
    auth: "x-api-key",
    listsModels: false,
  }),
  openrouter: info("openrouter", "OpenRouter", "OR", "openai-compatible", "https://openrouter.ai/api/v1"),
  gemini: info("gemini", "Gemini", "GE", "gemini", "https://generativelanguage.googleapis.com/v1beta", {
    auth: "x-api-key",
  }),
  groq: info("groq", "Groq", "GQ", "openai-compatible", "https://api.groq.com/openai/v1", { experimental: true }),
  mistral: info("mistral", "Mistral", "MI", "openai-compatible", "https://api.mistral.ai/v1", { experimental: true }),
  deepseek: info("deepseek", "DeepSeek", "DS", "openai-compatible", "https://api.deepseek.com/v1", {
    experimental: true,
  }),
  xai: info("xai", "xAI", "XA", "openai-compatible", "https://api.x.ai/v1", { experimental: true }),
  ollama: info("ollama", "Ollama", "OL", "openai-compatible", "http://localhost:11434/v1", { auth: "none" }),
  custom: info("custom", "Custom endpoint", "", "openai-compatible", "", { custom: true }),
};

export const PROVIDER_LIST: readonly ProviderInfo[] = PROVIDER_IDS.map((id) => PROVIDERS[id]);

/** The auth mode a profile really uses: its own choice (custom endpoints), else the preset's. */
export function effectiveAuth(provider: ProviderId, auth: AuthMode | undefined): AuthMode {
  return auth ?? PROVIDERS[provider].auth;
}

/** The slot a profile's key and header values sit in. Every config before the library used the provider id. */
export function keyRefOf(profile: { provider: ProviderId; keyRef?: string | undefined }): string {
  return profile.keyRef ?? profile.provider;
}
