import type { CouncilProfileConfig } from "@/core/config";
import { modelDedupeKey, type ModelEntry } from "@/models/types";

/** What "Test model" does on a failed result. `show: false` hides the button. */
export interface TestModelTarget {
  show: boolean;
  /** The library row to land on; `null` opens the Models tab alone. */
  modelId: string | null;
}

/**
 * Where "Test model" leads for the seat that took a session down. The session keeps its own copy of
 * the model (seat profiles), so the library row is found by provider, endpoint and model id. With no
 * seat to blame, the button opens the Models tab. With a seat whose model is no longer in the
 * library (a session opened from history), there is nothing to test and the button is hidden.
 */
export function testModelTarget(
  config: CouncilProfileConfig,
  seat: number | null,
  models: readonly ModelEntry[],
): TestModelTarget {
  if (seat === null) return { show: true, modelId: null };
  const profileId = config.defaults.seats[seat];
  const profile = config.profiles.find((candidate) => candidate.id === profileId);
  if (!profile) return { show: true, modelId: null };
  const key = modelDedupeKey(profile);
  const entry = models.find((model) => modelDedupeKey(model) === key);
  return entry ? { show: true, modelId: entry.id } : { show: false, modelId: null };
}
