import type { MessageKey } from "@/i18n";
import type { ModelEntry } from "@/models/types";
import { providerName } from "@/settings/providerName";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

/** More models than this and the list gets a search field (ui-ux-v2 §5.3). */
export const SEARCH_ABOVE = 5;

/** The two lines under a model's name: provider and model id, the way Settings shows them. */
export function modelSubtitle(model: ModelEntry, t: T): string {
  return `${providerName(model.provider, t)} · ${model.model}`;
}
