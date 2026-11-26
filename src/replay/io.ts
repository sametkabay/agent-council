import { exportSessionJson } from "@/core/redact";
import type { CouncilProfileConfig } from "@/core/config";
import { importSession, MAX_IMPORT_CHARS, type ImportResult } from "@/core/session";
import type { CouncilEvent } from "@/core/types";

/** Files over this size ask before they are read (design note §8.2). Below the hard limit. */
export const LARGE_FILE_BYTES = 10 * 1024 * 1024;

export function exportFileName(sid: string): string {
  return `agent-council-${sid.slice(0, 8).toLowerCase()}.json`;
}

export interface ExportMeta {
  sid: string;
  question: string;
  status: "running" | "completed" | "failed";
  config?: unknown;
}

/** Redacted `agent-council/session@1` JSON of the events a replay holds. */
export function buildExport(meta: ExportMeta, events: readonly CouncilEvent[], secrets: readonly string[], trace: boolean): string {
  return exportSessionJson({ ...meta, events }, secrets, { trace });
}

/** Reads the facts an export needs from the log itself. */
export function metaFromEvents(events: readonly CouncilEvent[], config?: unknown): ExportMeta | null {
  const created = events.find((event) => event.type === "session.created");
  if (!created) return null;
  const end = [...events].reverse().find((event) => event.type === "session.completed" || event.type === "session.failed");
  return {
    sid: created.sid,
    question: typeof created.data.question === "string" ? created.data.question : "",
    status: end ? (end.type === "session.completed" ? "completed" : "failed") : "running",
    ...(config === undefined ? {} : { config }),
  };
}

export function downloadText(name: string, text: string, type = "application/json"): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.rel = "noopener";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export interface FileLike {
  name: string;
  size: number;
  text(): Promise<string>;
}

export type FileImport =
  | { ok: true; name: string; events: CouncilEvent[]; question: string; config: CouncilProfileConfig | null }
  | { ok: false; issue: string | null; unreadable: boolean };

/** Reads and validates a file. Nothing in it is run, no key is asked for and no provider is called. */
export async function readImportFile(file: FileLike, secrets: readonly string[]): Promise<FileImport> {
  // Checked before reading, so a huge file is never loaded into memory. A UTF-8 file has no
  // more characters than bytes, so anything under this byte limit also fits the character limit.
  if (file.size > MAX_IMPORT_CHARS) return { ok: false, issue: "the file is too large", unreadable: false };
  let text: string;
  try {
    text = await file.text();
  } catch {
    return { ok: false, issue: null, unreadable: true };
  }
  const result: ImportResult = text.length > MAX_IMPORT_CHARS ? { ok: false, issues: ["the file is too large"] } : importSession(text, secrets);
  if (!result.ok) return { ok: false, issue: result.issues[0] ?? null, unreadable: false };
  return { ok: true, name: file.name, events: result.session.events, question: result.session.question, config: result.session.config };
}
