import { catalogRowId, resolveZibbyTextModel, ZIBBY_TEXT_MODELS } from "@/providers-http/zibbyModels";
import { createModelEntry, type ModelEntry } from "./types.ts";

/** Fixed catalog rows for the model library (no visitor keys). */
export function defaultZibbyModels(now = 1_700_000_000_000): ModelEntry[] {
  return ZIBBY_TEXT_MODELS.map((m, i) =>
    createModelEntry(
      { label: m.label, provider: m.kind, model: m.id },
      { now: now + i, id: catalogRowId(m.id) },
    ),
  );
}

/**
 * Normalize a stored library for the Zibby line: every row's `model` becomes a real catalog
 * id (legacy `gemini-*` / `ollama/…` ids are remapped in place so the list matches the call).
 * Custom endpoints collapse onto the catalog. `lastTest` is kept when the row id stays.
 */
export function sanitizeZibbyModels(entries: readonly ModelEntry[], now = Date.now()): ModelEntry[] {
  if (entries.length === 0) return defaultZibbyModels(now);
  const out: ModelEntry[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    if (seen.has(entry.id)) continue;
    seen.add(entry.id);
    const catalog = resolveZibbyTextModel(entry.model);
    const label =
      entry.label.trim() === "" || entry.label === entry.model
        ? catalog.label
        : entry.label;
    const next = createModelEntry(
      { label, provider: catalog.kind, model: catalog.id },
      { now: entry.createdAt || now, id: entry.id },
    );
    out.push(entry.lastTest ? { ...next, lastTest: entry.lastTest } : next);
  }
  return out.length > 0 ? out : defaultZibbyModels(now);
}
