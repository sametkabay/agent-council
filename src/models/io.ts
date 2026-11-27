import { findSecret } from "@/core/config";
import { redactValue } from "@/core/redact";
import {
  MODEL_LIMIT,
  modelDedupeKey,
  parseModelDraft,
  type ModelDraft,
  type ModelEntry,
} from "./types.ts";

export const MODELS_FORMAT = "agent-council/models";
export const MODELS_VERSION = 1;

export const MODELS_IO_LIMITS = {
  /** A file larger than this is refused before it is parsed. */
  maxFileBytes: 256 * 1024,
  maxModelsInFile: MODEL_LIMIT,
  maxModelsTotal: MODEL_LIMIT,
} as const;

/** One model in a file. Everything the user stated, nothing a vault holds. */
export type ExportedModel = ModelDraft;

export interface ModelsFile {
  format: typeof MODELS_FORMAT;
  version: typeof MODELS_VERSION;
  exportedAt: string;
  /** Always `false`. Keys and header values never go in a file; the field says so out loud. */
  includesKeys: false;
  models: ExportedModel[];
}

function exportRow(entry: ModelEntry): ExportedModel {
  return {
    label: entry.label,
    provider: entry.provider,
    model: entry.model,
    ...(entry.baseUrl === undefined ? {} : { baseUrl: entry.baseUrl }),
    ...(entry.auth === undefined ? {} : { auth: entry.auth }),
    ...(entry.headerNames === undefined || entry.headerNames.length === 0 ? {} : { headerNames: entry.headerNames }),
  };
}

export interface ExportOptions {
  /** `vault.secrets()`. Scrubbed from the whole file as a second line behind the field list. */
  secrets?: readonly string[];
  /** Epoch ms for `exportedAt`. Default now. */
  exportedAt?: number;
}

/**
 * The models as an `agent-council/models` v1 file. There is no option to include keys: a key or a
 * header value is not a field of `ModelEntry`, so there is nothing to include, and the finished
 * file is checked for secrets once more before it is returned.
 */
export function exportModelsJson(entries: readonly ModelEntry[], options: ExportOptions = {}): string {
  const file: ModelsFile = {
    format: MODELS_FORMAT,
    version: MODELS_VERSION,
    exportedAt: new Date(options.exportedAt ?? Date.now()).toISOString(),
    includesKeys: false,
    models: entries.map(exportRow),
  };
  const clean = redactValue(file, options.secrets ?? []);
  const secret = findSecret(clean, "export");
  if (secret) throw new Error(`refusing to export: ${secret}`);
  return `${JSON.stringify(clean, null, 2)}\n`;
}

export function exportFileName(at = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `agent-council-models-${at.getFullYear()}${pad(at.getMonth() + 1)}${pad(at.getDate())}.json`;
}

export type ImportErrorCode =
  | "tooLarge"
  | "invalidJson"
  | "wrongFormat"
  | "unsupportedVersion"
  | "hasSecrets"
  | "empty"
  | "tooMany"
  | "tooManyTotal";

export interface ImportOptions {
  /** Models already in the library: duplicates are matched against them, and the total is capped. */
  existing?: readonly ModelEntry[];
}

export type ImportResult =
  | {
      ok: true;
      /** Drafts to add. Ids, vault slots and timestamps are given when they are stored. */
      models: ModelDraft[];
      /** Rows that did not validate. */
      invalid: number;
      /** Rows already in the library, or repeated in the file. */
      duplicates: number;
    }
  | { ok: false; code: ImportErrorCode; detail?: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Reads an `agent-council/models` file. A file that carries anything secret is refused as a whole:
 * a field named like a credential (`apiKey`, `token`, ...), a value shaped like a key, or
 * `includesKeys: true`. The size cap comes first, so a huge file is never parsed.
 */
export function parseModelsFile(text: string, options: ImportOptions = {}): ImportResult {
  if (new TextEncoder().encode(text).length > MODELS_IO_LIMITS.maxFileBytes) {
    return { ok: false, code: "tooLarge" };
  }
  let root: unknown;
  try {
    root = JSON.parse(text);
  } catch {
    return { ok: false, code: "invalidJson" };
  }
  if (!isRecord(root) || root.format !== MODELS_FORMAT) return { ok: false, code: "wrongFormat" };
  if (root.version !== MODELS_VERSION) return { ok: false, code: "unsupportedVersion" };
  const secret = findSecret(root, "file");
  if (secret) return { ok: false, code: "hasSecrets", detail: secret };
  if (root.includesKeys !== false) {
    return { ok: false, code: "hasSecrets", detail: "file.includesKeys must be false" };
  }
  if (!Array.isArray(root.models) || root.models.length === 0) return { ok: false, code: "empty" };
  if (root.models.length > MODELS_IO_LIMITS.maxModelsInFile) return { ok: false, code: "tooMany" };

  const seen = new Set((options.existing ?? []).map((entry) => modelDedupeKey(entry)));
  const models: ModelDraft[] = [];
  let invalid = 0;
  let duplicates = 0;
  for (const row of root.models) {
    const parsed = parseModelDraft(row);
    if (!parsed.ok) {
      invalid += 1;
      continue;
    }
    const key = modelDedupeKey(parsed.value);
    if (seen.has(key)) {
      duplicates += 1;
      continue;
    }
    seen.add(key);
    models.push(parsed.value);
  }
  if (models.length === 0 && duplicates === 0) return { ok: false, code: "empty" };
  if ((options.existing?.length ?? 0) + models.length > MODELS_IO_LIMITS.maxModelsTotal) {
    return { ok: false, code: "tooManyTotal" };
  }
  return { ok: true, models, invalid, duplicates };
}
