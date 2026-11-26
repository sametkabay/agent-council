export type SegmentKind = "plain" | "redacted" | "hit";

export interface Segment {
  text: string;
  kind: SegmentKind;
}

export const REDACTED = "[REDACTED]";

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** How many `[REDACTED]` marks a text carries. */
export function countRedacted(text: string): number {
  return text.split(REDACTED).length - 1;
}

/**
 * Cuts a text at `[REDACTED]` marks and at search hits. Everything shown in the inspector is
 * already redacted by `core/redact`; the marks only make that visible. Search runs on the same
 * redacted text, never on anything else.
 */
export function markText(text: string, needle = ""): Segment[] {
  const pieces = text.split(REDACTED);
  const out: Segment[] = [];
  const query = needle.trim();
  const pattern = query === "" ? null : new RegExp(escapeRegExp(query), "giu");
  pieces.forEach((piece, index) => {
    if (index > 0) out.push({ text: REDACTED, kind: "redacted" });
    if (piece === "") return;
    if (!pattern) {
      out.push({ text: piece, kind: "plain" });
      return;
    }
    let cursor = 0;
    for (const match of piece.matchAll(pattern)) {
      const at = match.index ?? 0;
      if (match[0] === "") continue;
      if (at > cursor) out.push({ text: piece.slice(cursor, at), kind: "plain" });
      out.push({ text: match[0], kind: "hit" });
      cursor = at + match[0].length;
    }
    if (cursor < piece.length) out.push({ text: piece.slice(cursor), kind: "plain" });
  });
  return out;
}
