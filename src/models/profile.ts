import type { CouncilProfile } from "@/core/config";
import type { ConnectionTarget } from "@/providers-http";
import type { KeyVault } from "@/vault/keyVault";
import type { ModelEntry } from "./types.ts";

/**
 * A model as one seat of a session config: a snapshot, so deleting or editing the model later
 * leaves past sessions alone. It carries the vault slot (`keyRef`) and header *names*; never a
 * key or a header value.
 */
export function toProfile(entry: ModelEntry, id: string): CouncilProfile {
  return {
    id,
    label: entry.label,
    kind: "http",
    provider: entry.provider,
    model: entry.model,
    ...(entry.baseUrl === undefined ? {} : { baseUrl: entry.baseUrl }),
    ...(entry.auth === undefined ? {} : { auth: entry.auth }),
    keyRef: entry.keyRef,
    ...(entry.headerNames === undefined || entry.headerNames.length === 0 ? {} : { headerNames: entry.headerNames }),
  };
}

/** What a connection call needs for a saved model, read from the vault at call time. */
export function connectionTargetFor(entry: ModelEntry, vault: KeyVault): ConnectionTarget {
  return {
    provider: entry.provider,
    baseUrl: entry.baseUrl,
    auth: entry.auth,
    apiKey: vault.get(entry.keyRef),
    headers: vault.getHeaders(entry.keyRef, entry.headerNames ?? []),
  };
}
