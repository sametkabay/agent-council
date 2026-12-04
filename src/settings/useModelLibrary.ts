import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  exportModelsFile,
  importModelsText,
  recordTest,
  removeModel,
  restoreModel,
  saveModel,
  type ImportSummary,
  type ModelsPort,
  type RemovedModel,
  type SaveModelInput,
} from "@/models/library";
import type { ModelEntry } from "@/models/types";
import { sanitizeZibbyModels } from "@/models/zibbySeed";
import { resolveZibbyTextModel, type ConnectionResult } from "@/providers-http";
import type { KeyVault } from "@/vault/keyVault";

export interface ModelLibrary {
  /** The models have been read from storage. */
  ready: boolean;
  /** `false` when IndexedDB is not there and the library lives in memory until the tab closes. */
  persistent: boolean;
  /** Oldest first. */
  models: readonly ModelEntry[];
  vault: KeyVault;
  /** Bumped whenever a key changes, so a row's key chip re-reads the vault. */
  rev: number;
  /** Ids with a test in flight. */
  testing: ReadonlySet<string>;
  save: (input: SaveModelInput) => Promise<ModelEntry>;
  remove: (entry: ModelEntry) => Promise<RemovedModel>;
  restore: (removed: RemovedModel) => Promise<void>;
  test: (entry: ModelEntry) => Promise<ConnectionResult>;
  importText: (text: string) => Promise<ImportSummary>;
  exportFile: () => { name: string; text: string };
  /** Something outside the library changed the vault or the store. */
  refresh: () => Promise<void>;
}

/**
 * The model library as the UI sees it: the list, and the few things done to it. A port of
 * `null` means storage is still opening. All the rules sit in `models/library.ts`; this is only
 * the React state around them.
 */
export function useModelLibrary(port: ModelsPort | null, persistent: boolean, vault: KeyVault): ModelLibrary {
  const [models, setModels] = useState<readonly ModelEntry[]>([]);
  /** The port the current `models` were read from. `ready` is "that is the port now in use". */
  const [loadedFrom, setLoadedFrom] = useState<ModelsPort | null>(null);
  const ready = port !== null && loadedFrom === port;
  const [rev, setRev] = useState(0);
  const [testing, setTesting] = useState<ReadonlySet<string>>(new Set());
  const live = useRef(true);

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const refresh = useCallback(async () => {
    if (!port) return;
    const next = await port.listModels();
    if (!live.current) return;
    setModels(next);
    setRev((n) => n + 1);
    setLoadedFrom(port);
  }, [port]);

  useEffect(() => {
    refresh().catch(() => {
      // An unreadable store shows an empty library rather than a spinner that never ends.
      if (live.current) setLoadedFrom(port);
    });
  }, [refresh, port]);

  const need = (): ModelsPort => {
    if (!port) throw new Error("the model library is not open yet");
    return port;
  };

  return useMemo<ModelLibrary>(
    () => ({
      ready,
      persistent,
      models,
      vault,
      rev,
      testing,
      refresh,
      async save(input) {
        const entry = await saveModel(need(), vault, input);
        await refresh();
        return entry;
      },
      async remove(entry) {
        const removed = await removeModel(need(), vault, entry);
        await refresh();
        return removed;
      },
      async restore(removed) {
        await restoreModel(need(), vault, removed);
        await refresh();
      },
      async test(entry) {
        setTesting((all) => new Set(all).add(entry.id));
        try {
          const started = performance.now();
          // Catalog membership is the connection check — Zibby holds the keys.
          resolveZibbyTextModel(entry.model);
          const result: ConnectionResult = { ok: true, ms: Math.round(performance.now() - started), via: "list" };
          await recordTest(need(), entry.id, result, Date.now());
          await refresh();
          return result;
        } finally {
          if (live.current) {
            setTesting((all) => {
              const next = new Set(all);
              next.delete(entry.id);
              return next;
            });
          }
        }
      },
      async importText(text) {
        const summary = await importModelsText(need(), text, models);
        const remapped = sanitizeZibbyModels(await need().listModels());
        // putModels overwrites by id; skipping clearModels keeps the prior list if the put fails.
        await need().putModels(remapped);
        await refresh();
        return summary;
      },
      exportFile: () => exportModelsFile(models, vault),
    }),
    // `need` only reads `port`, which `refresh` already depends on.
    // oxlint-disable-next-line react/exhaustive-deps
    [ready, persistent, models, vault, rev, testing, refresh, port],
  );
}
