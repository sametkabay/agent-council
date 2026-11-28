import type { MessageKey } from "@/i18n";
import { MODELS_IO_LIMITS, type ImportErrorCode } from "@/models/io";
import type { ImportSummary } from "@/models/library";
import { downloadText } from "@/replay/io";
import type { ModelLibrary } from "./useModelLibrary.ts";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

const FAILURES: Record<ImportErrorCode, MessageKey> = {
  tooLarge: "mdlImpTooLarge",
  invalidJson: "mdlImpFormat",
  wrongFormat: "mdlImpFormat",
  unsupportedVersion: "mdlImpVersion",
  hasSecrets: "mdlImpSecrets",
  empty: "mdlImpEmpty",
  tooMany: "mdlImpTooMany",
  tooManyTotal: "mdlImpLimit",
};

/** What an import did, in a sentence: "4 added, 1 already there", or why it was refused. */
export function describeImport(summary: ImportSummary, t: T): string {
  if (!summary.ok) return t(FAILURES[summary.code], { max: MODELS_IO_LIMITS.maxModelsTotal });
  const parts = [t("mdlImpAdded", { n: summary.added })];
  if (summary.duplicates > 0) parts.push(t("mdlImpDup", { n: summary.duplicates }));
  if (summary.invalid > 0) parts.push(t("mdlImpInvalid", { n: summary.invalid }));
  return parts.join(", ");
}

/** What an export did, in a sentence: "1 model exported", "3 models exported". */
export function describeExport(count: number, t: T): string {
  return t(count === 1 ? "mdlExportedOne" : "mdlExported", { n: count });
}

/** Reads a chosen file and imports it. A file past the size cap is refused without being read. */
export async function importModelsFile(library: ModelLibrary, file: File): Promise<ImportSummary> {
  if (file.size > MODELS_IO_LIMITS.maxFileBytes) return { ok: false, code: "tooLarge" };
  let text: string;
  try {
    text = await file.text();
  } catch {
    return { ok: false, code: "invalidJson" };
  }
  return library.importText(text);
}

/** Saves the models file. It never holds a key; see `exportModelsJson`. */
export function downloadModelsFile(library: ModelLibrary): void {
  const { name, text } = library.exportFile();
  downloadText(name, text);
}
