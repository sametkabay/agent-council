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
 * Normalize a stored library for the Zibby line: drop custom endpoints onto the catalog,
 * strip base URL / auth extras from presets. Model ids stay as stored so session history
 * still finds the same library row; `createZibbyModel` maps them onto the catalog at call time.
 */
export function sanitizeZibbyModels(entries: readonly ModelEntry[], now = Date.now()): ModelEntry[] {
  if (entries.length === 0) return defaultZibbyModels(now);
  const out: ModelEntry[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    if (seen.has(entry.id)) continue;
    seen.add(entry.id);
    if (entry.provider === "custom") {
      const catalog = resolveZibbyTextModel(entry.model);
      out.push(
        createModelEntry(
          { label: entry.label.trim() || catalog.label, provider: catalog.kind, model: catalog.id },
          { now: entry.createdAt || now, id: entry.id },
        ),
      );
      continue;
    }
    out.push(
      createModelEntry(
        { label: entry.label, provider: entry.provider, model: entry.model },
        { now: entry.createdAt || now, id: entry.id },
      ),
    );
  }
  return out.length > 0 ? out : defaultZibbyModels(now);
}
