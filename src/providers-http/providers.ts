import type { ProviderId } from "@/core/config";
import { PROVIDER_IDS } from "@/core/config";

/**
 * What the app may know about a provider. There is deliberately no model field: the user types
 * the model, and no model is ever suggested or preselected.
 */
export interface ProviderInfo {
  id: ProviderId;
  name: string;
  baseUrl: string;
}

export const PROVIDERS: Readonly<Record<ProviderId, ProviderInfo>> = {
  openai: { id: "openai", name: "OpenAI", baseUrl: "https://api.openai.com/v1" },
  anthropic: { id: "anthropic", name: "Anthropic", baseUrl: "https://api.anthropic.com" },
  openrouter: { id: "openrouter", name: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1" },
  gemini: {
    id: "gemini",
    name: "Gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
  },
};

export const PROVIDER_LIST: readonly ProviderInfo[] = PROVIDER_IDS.map((id) => PROVIDERS[id]);
