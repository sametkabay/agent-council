import { BookOpen, CircleAlert, CircleCheck, Clock, Hourglass, LoaderCircle, PenLine, Square, type LucideIcon } from "lucide-react";
import type { ReactElement } from "react";
import { glyphChar } from "@/hall/glyphChars";
import { GlyphIcon } from "@/hall/glyphs";
import type { StatusKey } from "./status";

/** One icon per state of the vocabulary (ui-ux-v3 §3.4). The icon is never the only carrier: the word sits beside it. */
const STATUS_ICON: Record<StatusKey, LucideIcon> = {
  waiting: Clock,
  thinking: LoaderCircle,
  thinkingLong: Hourglass,
  writing: PenLine,
  reading: BookOpen,
  done: CircleCheck,
  failed: CircleAlert,
  stopped: Square,
};

/**
 * The seat's status chip: the one place a seat's state is said (§1.2 "one state, one place").
 * `label` comes from `statusText`, so the chip, the inspector and the announcer share their words.
 * `from` is the seat whose paper a reader holds: "Reading ← ▲". The glyph is drawn, and named for a
 * screen reader by its character.
 */
export function StatusChip({ status, label, from }: { status: StatusKey; label: string; from?: number }): ReactElement {
  const Icon = STATUS_ICON[status];
  return (
    <span className="status-chip" data-status={status}>
      <Icon className="status-chip__icon" size={14} strokeWidth={2} aria-hidden="true" />
      <span className="status-chip__text">{label}</span>
      {from === undefined ? null : (
        <span className="status-chip__from">
          <span aria-hidden="true">←</span>
          <GlyphIcon seat={from} size={11} />
          <span className="visually-hidden">{glyphChar(from)}</span>
        </span>
      )}
    </span>
  );
}
