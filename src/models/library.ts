import { effectiveAuth, type ConnectionResult } from "@/providers-http";
import { ModelLimitError } from "@/storage/db";
import type { KeyVault } from "@/vault/keyVault";
import { exportFileName, exportModelsJson, parseModelsFile, type ImportErrorCode } from "./io.ts";
import {
  createModelEntry,
  MODEL_LIMIT,
  parseModelEntry,
  toLastTest,
  type LastTest,
  type ModelDraft,
  type ModelEntry,
} from "./types.ts";

/**
 * What the Settings UI does with the model library, apart from drawing it: saving a model together
 * with its key, deleting with undo, recording a test, importing and exporting. Everything here takes
 * its storage and its vault as arguments, so it tests without a browser.
 */

/** The part of `SessionStore` the library needs. The memory port below stands in when IndexedDB is not there. */
export interface ModelsPort {
  listModels(): Promise<ModelEntry[]>;
  putModel(entry: ModelEntry): Promise<void>;
  putModels(entries: readonly ModelEntry[]): Promise<void>;
  deleteModel(id: string): Promise<void>;
  clearModels(): Promise<void>;
}

/** A library held in memory (private mode, no IndexedDB): it lasts as long as the tab, with the same rules. */
export function createMemoryModelsPort(): ModelsPort {
  const held = new Map<string, ModelEntry>();
  const put = (entries: readonly ModelEntry[]) => {
    const checked = entries.map((entry) => {
      const parsed = parseModelEntry(entry);
      if (!parsed.ok) throw new Error(`invalid model: ${parsed.issues.join("; ")}`);
      return parsed.value;
    });
    const added = new Set(checked.map((entry) => entry.id).filter((id) => !held.has(id)));
    if (held.size + added.size > MODEL_LIMIT) throw new ModelLimitError();
    for (const entry of checked) held.set(entry.id, entry);
  };
  return {
    listModels: async () => [...held.values()].sort((a, b) => a.createdAt - b.createdAt),
    putModel: async (entry) => put([entry]),
    putModels: async (entries) => put(entries),
    deleteModel: async (id) => void held.delete(id),
    clearModels: async () => held.clear(),
  };
}

/** How a model's key stands right now, for the chip on its row. */
export type KeyState = "none" | "session" | "device" | "missing";

export function keyState(entry: Pick<ModelEntry, "provider" | "auth" | "keyRef">, vault: KeyVault): KeyState {
  if (effectiveAuth(entry.provider, entry.auth) === "none") return "none";
  if (!vault.has(entry.keyRef)) return "missing";
  return vault.isRemembered(entry.keyRef) ? "device" : "session";
}

/** The models that read their key from this vault slot. */
export function keyUsers(models: readonly ModelEntry[], keyRef: string, exceptId?: string): ModelEntry[] {
  return models.filter((model) => model.keyRef === keyRef && model.id !== exceptId);
}

/** How many models a new key for `keyRef` would reach besides the one being saved, for the "change it for all?" question. */
export function sharedKeyCount(models: readonly ModelEntry[], keyRef: string, selfId?: string): number {
  return keyUsers(models, keyRef, selfId).length;
}

/** `Keys remembered on this device`: the slots that also sit in localStorage. */
export function rememberedKeyCount(vault: KeyVault): number {
  return vault.keyRefs().filter((ref) => vault.isRemembered(ref)).length;
}

export interface SaveModelInput {
  draft: ModelDraft;
  /** The model being edited. Absent for a new one. */
  existing?: ModelEntry;
  /** A key the user typed. Empty or absent leaves the slot as it is. */
  apiKey?: string;
  /** Whether the typed key (and header values) also go to localStorage. */
  remember: boolean;
  /** A custom endpoint's extra header values: they replace what the slot holds. Absent leaves them. */
  headerValues?: Readonly<Record<string, string>>;
  /** A duplicate of a custom endpoint starts from the key and headers of the model it came from. */
  copyKeyFrom?: string;
  lastTest?: LastTest | undefined;
  now?: number;
}

/**
 * Saves a model, then its secrets. The model goes first: if the library refuses it (the 31st model)
 * nothing was written to the vault. Throws `ModelLimitError` then, or an `Error` for an invalid draft.
 */
export async function saveModel(port: ModelsPort, vault: KeyVault, input: SaveModelInput): Promise<ModelEntry> {
  const now = input.now ?? Date.now();
  const { existing, draft } = input;
  let entry: ModelEntry;
  if (existing) {
    const parsed = parseModelEntry({
      id: existing.id,
      keyRef: existing.keyRef,
      createdAt: existing.createdAt,
      ...draft,
      updatedAt: now,
      ...(input.lastTest === undefined ? {} : { lastTest: input.lastTest }),
    });
    if (!parsed.ok) throw new Error(parsed.issues.join("; "));
    entry = parsed.value;
  } else {
    entry = createModelEntry(draft, { now });
    if (input.lastTest) entry = { ...entry, lastTest: input.lastTest };
  }
  await port.putModel(entry);

  const typed = input.apiKey?.trim() ?? "";
  const mode = effectiveAuth(entry.provider, entry.auth);
  if (mode === "none") {
    // An endpoint that takes no key keeps none: a key left from an earlier auth mode would sit unused.
    vault.set(entry.keyRef, "", false);
  } else if (typed !== "") {
    vault.set(entry.keyRef, typed, input.remember);
  } else if (input.copyKeyFrom && input.copyKeyFrom !== entry.keyRef) {
    const key = vault.get(input.copyKeyFrom);
    if (key) vault.set(entry.keyRef, key, vault.isRemembered(input.copyKeyFrom));
  }

  if (entry.provider === "custom") {
    const names = entry.headerNames ?? [];
    if (input.headerValues !== undefined) {
      const remember = typed !== "" ? input.remember : vault.isRemembered(entry.keyRef) || input.remember;
      vault.setHeaders(entry.keyRef, input.headerValues, remember);
    } else if (input.copyKeyFrom && input.copyKeyFrom !== entry.keyRef) {
      vault.setHeaders(entry.keyRef, vault.getHeaders(input.copyKeyFrom, names), vault.isRemembered(input.copyKeyFrom));
    }
  }
  return entry;
}

/** Everything needed to put a deleted model back, secrets included. It lives in memory for the undo toast only. */
export interface RemovedModel {
  entry: ModelEntry;
  key: string | null;
  headers: Record<string, string>;
  remembered: boolean;
  /** A custom endpoint's own slot was emptied with it. A preset's shared key is never touched. */
  slotCleared: boolean;
}

/**
 * Deletes a model at once. A custom endpoint's key and header values go with it, so a deleted
 * model leaves no secret behind; a preset's key is shared with the other models of its provider
 * and stays.
 */
export async function removeModel(port: ModelsPort, vault: KeyVault, entry: ModelEntry): Promise<RemovedModel> {
  const own = entry.provider === "custom";
  const removed: RemovedModel = {
    entry,
    key: own ? vault.get(entry.keyRef) : null,
    headers: own ? vault.getHeaders(entry.keyRef, entry.headerNames ?? []) : {},
    remembered: own ? vault.isRemembered(entry.keyRef) : false,
    slotCleared: own,
  };
  await port.deleteModel(entry.id);
  if (own) vault.clear(entry.keyRef);
  return removed;
}

/** Undo of `removeModel`. Throws `ModelLimitError` when the library filled up meanwhile. */
export async function restoreModel(port: ModelsPort, vault: KeyVault, removed: RemovedModel): Promise<void> {
  await port.putModel(removed.entry);
  if (!removed.slotCleared) return;
  if (removed.key) vault.set(removed.entry.keyRef, removed.key, removed.remembered);
  if (Object.keys(removed.headers).length > 0) vault.setHeaders(removed.entry.keyRef, removed.headers, removed.remembered);
}

/** Keeps a finished test on the saved model. A model deleted while it ran is left alone. */
export async function recordTest(port: ModelsPort, id: string, result: ConnectionResult, at: number): Promise<ModelEntry | null> {
  const current = (await port.listModels()).find((entry) => entry.id === id);
  if (!current) return null;
  const next = { ...current, lastTest: toLastTest(result, at) };
  await port.putModel(next);
  return next;
}

export type ImportSummary =
  | { ok: true; added: number; duplicates: number; invalid: number }
  | { ok: false; code: ImportErrorCode; detail?: string };

/** Reads an `agent-council/models` file and adds what is new. All or nothing: a file that would pass 30 models adds none. */
export async function importModelsText(port: ModelsPort, text: string, existing: readonly ModelEntry[], now = Date.now()): Promise<ImportSummary> {
  const parsed = parseModelsFile(text, { existing });
  if (!parsed.ok) return parsed.detail === undefined ? { ok: false, code: parsed.code } : { ok: false, code: parsed.code, detail: parsed.detail };
  const entries = parsed.models.map((draft, index) => createModelEntry(draft, { now: now + index }));
  if (entries.length > 0) {
    try {
      await port.putModels(entries);
    } catch (error) {
      if (error instanceof ModelLimitError) return { ok: false, code: "tooManyTotal" };
      throw error;
    }
  }
  return { ok: true, added: entries.length, duplicates: parsed.duplicates, invalid: parsed.invalid };
}

/** The models file and its name. Never any key: see `exportModelsJson`. */
export function exportModelsFile(models: readonly ModelEntry[], vault: KeyVault, at = new Date()): { name: string; text: string } {
  return { name: exportFileName(at), text: exportModelsJson(models, { secrets: vault.secrets(), exportedAt: at.getTime() }) };
}
