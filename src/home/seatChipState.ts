import { keyState } from "@/models/library";
import type { ModelEntry } from "@/models/types";
import type { KeyVault } from "@/vault/keyVault";

/** What a seat chip says about its seat: `empty` and `removed` need a choice; `nokey` can still start after a key is entered. */
export type SeatChipState = "empty" | "ready" | "nokey" | "removed";

export function seatChipState(modelId: string | null, models: readonly ModelEntry[], vault: KeyVault): SeatChipState {
  if (modelId === null) return "empty";
  const model = models.find((entry) => entry.id === modelId);
  if (!model) return "removed";
  return keyState(model, vault) === "missing" ? "nokey" : "ready";
}
