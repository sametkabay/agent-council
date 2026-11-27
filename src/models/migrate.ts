import type { CouncilProfileConfig } from "@/core/config";
import { createModelEntry, modelDedupeKey, MODEL_LIMIT, parseModelDraft, type ModelEntry } from "./types.ts";

/**
 * One model per distinct `(provider, endpoint, model)` in a config saved before the model
 * library existed (ui-ux-v2 §4.3.3). The name is the model id. A profile that does not make a
 * valid model is skipped. Keys need no move: `keyRef` is the provider id, as the vault always had it.
 */
export function entriesFromLegacyConfig(
  config: CouncilProfileConfig,
  existing: readonly ModelEntry[],
  now: number,
  newId?: () => string,
): ModelEntry[] {
  const seen = new Set(existing.map((entry) => modelDedupeKey(entry)));
  const made: ModelEntry[] = [];
  for (const profile of config.profiles) {
    if (existing.length + made.length >= MODEL_LIMIT) break;
    const draft = parseModelDraft({
      label: profile.model,
      provider: profile.provider,
      model: profile.model,
      ...(profile.baseUrl === undefined ? {} : { baseUrl: profile.baseUrl }),
    });
    if (!draft.ok) continue;
    const key = modelDedupeKey(draft.value);
    if (seen.has(key)) continue;
    seen.add(key);
    made.push(createModelEntry(draft.value, { now: now + made.length, ...(newId ? { id: newId() } : {}) }));
  }
  return made;
}
