import { Check, Copy } from "lucide-react";
import { useRef, useState, type KeyboardEvent, type ReactElement, type ReactNode } from "react";
import type { MessageKey } from "@/i18n";
import { glyphChar } from "@/hall/glyphChars";
import { GlyphIcon } from "@/hall/glyphs";
import { useFlash } from "@/ui/useFlash";
import type { CallStatus } from "./calls";
import { PHASE_KEYS, seatShort, type Translate } from "./format";
import { markText } from "./marked";
import { isStatusKey, statusText, type StatusKey } from "@/stage/status";
import type { EventPhase } from "@/core/types";

/** The seat's glyph and short name. The glyph is decoration; the text always follows it. */
export function SeatTag({ seat, t }: { seat: number | "hakem" | null; t: Translate }): ReactElement {
  if (seat === null) return <span className="ins-seat">—</span>;
  if (seat === "hakem") {
    return (
      <span className="ins-seat" title={t("insp_referee")}>
        <span className="ins-hglyph" aria-hidden="true">
          H
        </span>
        <span className="ins-sr">{t("insp_referee")}</span>
      </span>
    );
  }
  return (
    <span className="ins-seat">
      <GlyphIcon seat={seat} size={16} />
      <span>{seatShort(seat, t)}</span>
      <span className="ins-sr"> {glyphChar(seat)}</span>
    </span>
  );
}

/** A call's word comes from the seat vocabulary (ui-ux-v3 §3.4); only retry and skipped are the inspector's own. */
const STATUS_WORDS: Record<CallStatus, StatusKey | MessageKey> = {
  queued: "waiting",
  running: "thinking",
  done: "done",
  failed: "failed",
  retry: "insp_status_retry",
  cancelled: "stopped",
  skipped: "insp_status_skipped",
};

function callStatusText(status: CallStatus, t: Translate, writing = false): string {
  if (writing && status === "running") return statusText("writing", t);
  const word = STATUS_WORDS[status];
  return isStatusKey(word) ? statusText(word, t) : t(word);
}

function StatusIcon({ status }: { status: CallStatus }): ReactElement {
  const common = { width: 16, height: 16, viewBox: "-8 -8 16 16", "aria-hidden": true, focusable: false, className: "ins-icon" } as const;
  switch (status) {
    case "queued":
      return (
        <svg {...common}>
          <circle r="5.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="3 2.5" />
        </svg>
      );
    case "running":
      return (
        <svg {...common} className="ins-icon ins-spin">
          <path d="M-5.5 0 A5.5 5.5 0 0 1 5.5 0" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
    case "done":
      return (
        <svg {...common}>
          <path d="M-5 0 L-1.5 3.5 L5 -4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "failed":
      return (
        <svg {...common}>
          <polygon points="2.9,-7 7,-2.9 7,2.9 2.9,7 -2.9,7 -7,2.9 -7,-2.9 -2.9,-7" transform="scale(0.85)" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <path d="M0 -3 V1 M0 3.2 V3.4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
    case "retry":
      return (
        <svg {...common}>
          <path d="M5 -1 A5 5 0 1 0 3.5 3.5 M5 -5 V-1 H1" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "cancelled":
      return (
        <svg {...common}>
          <rect x="-4" y="-4" width="8" height="8" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      );
    default:
      return (
        <svg {...common}>
          <path d="M-4.5 0 H4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
  }
}

/** Status as an outline icon plus its word. Colour is a bonus. */
export function StatusBadge({ status, t, extra, extraTitle, writing = false }: { status: CallStatus; t: Translate; extra?: string; extraTitle?: string; writing?: boolean }): ReactElement {
  return (
    <span className="ins-status" data-status={status} {...(extraTitle ? { title: extraTitle } : {})}>
      <StatusIcon status={status} />
      <span>
        {callStatusText(status, t, writing)}
        {extra ? ` ${extra}` : ""}
      </span>
    </span>
  );
}

export function PhaseTag({ phase, t }: { phase: EventPhase | null; t: Translate }): ReactElement {
  if (phase === null) return <span>—</span>;
  return (
    <span className="ins-phase" data-phase={phase}>
      <svg width="16" height="16" viewBox="-8 -8 16 16" aria-hidden="true" focusable="false" className="ins-icon">
        {phase === "score" ? (
          <path d="M-5 -3 H5 M-5 0 H3 M-5 3 H1" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        ) : phase === "referee" ? (
          <path d="M-5 -2 L1 -6 L4 -2 L-2 2 Z M-1 1 L4 6" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
        ) : (
          <>
            <path d="M-4.5 -6 H2.5 L5 -3.5 V6 H-4.5 Z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
            {phase === "critique" ? <path d="M-2 -2 V4" stroke="currentColor" strokeWidth="1.5" /> : <path d="M-2 -1 H2 M-2 2 H2" stroke="currentColor" strokeWidth="1.5" />}
          </>
        )}
      </svg>
      <span>{t(PHASE_KEYS[phase])}</span>
    </span>
  );
}

/** Text with `[REDACTED]` marked and optional search hits. */
export function Marked({ text, needle = "", t }: { text: string; needle?: string; t: Translate }): ReactElement {
  return (
    <>
      {markText(text, needle).map((segment, index) =>
        segment.kind === "plain" ? (
          segment.text
        ) : segment.kind === "redacted" ? (
          <mark key={index} className="redacted" title={t("insp_redacted")}>
            <svg width="11" height="11" viewBox="-6 -7 12 14" aria-hidden="true" focusable="false">
              <path d="M0 -6 L5 -4 V0 C5 3 2.5 5 0 6 C-2.5 5 -5 3 -5 0 V-4 Z" fill="none" stroke="currentColor" strokeWidth="1.3" />
            </svg>
            {segment.text}
          </mark>
        ) : (
          <mark key={index} className="hit">
            {segment.text}
          </mark>
        ),
      )}
    </>
  );
}

export const LONG_TEXT = 4000;

/** A scrollable, focusable text region. Over `LONG_TEXT` characters only the start shows until asked. */
export function TextBlock({
  text,
  label,
  t,
  needle,
  limit = LONG_TEXT,
}: {
  text: string;
  label: string;
  t: Translate;
  needle?: string;
  limit?: number;
}): ReactElement {
  const [full, setFull] = useState(false);
  const clipped = !full && text.length > limit;
  return (
    <div className="ins-text">
      <pre role="region" aria-label={label} tabIndex={0} className="ins-pre">
        <Marked text={clipped ? text.slice(0, limit) : text} t={t} {...(needle === undefined ? {} : { needle })} />
        {clipped ? "…" : ""}
      </pre>
      {clipped ? (
        <button type="button" className="ins-btn" onClick={() => setFull(true)}>
          {t("insp_showAll", { n: text.length })}
        </button>
      ) : null}
    </div>
  );
}

/**
 * Copies text. On success the icon turns into a check for 1.2 s and the status line says "Copied",
 * then the line clears (ui-ux-v2 §8.3). A failure stays as text. The text is already redacted.
 */
export function CopyButton({ text, t, label }: { text: string; t: Translate; label?: string }): ReactElement {
  const [copied, flashCopied] = useFlash();
  const [failed, setFailed] = useState(false);
  const copy = async () => {
    try {
      await globalThis.navigator.clipboard.writeText(text);
      setFailed(false);
      flashCopied();
    } catch {
      setFailed(true);
    }
  };
  const done = copied && !failed;
  return (
    <span className="ins-copy">
      <button type="button" className="ins-btn" onClick={copy}>
        {done ? <Check size={16} strokeWidth={1.75} aria-hidden="true" focusable="false" /> : <Copy size={16} strokeWidth={1.75} aria-hidden="true" focusable="false" />}
        {label ?? t("insp_copy")}
      </button>
      <span role="status" className="ins-note">
        {failed ? t("insp_copyFailed") : done ? t("insp_copied") : ""}
      </span>
    </span>
  );
}

export interface TabSpec<Id extends string> {
  id: Id;
  label: ReactNode;
  /** Plain text for the accessible name when `label` carries markup. */
  name?: string;
}

interface TabsProps<Id extends string> {
  label: string;
  tabs: ReadonlyArray<TabSpec<Id>>;
  active: Id;
  onChange: (id: Id) => void;
  /** Prefix that ties tabs to panels: `${idBase}-tab-${id}`, `${idBase}-panel-${id}`. */
  idBase: string;
  className?: string;
}

/** WAI-ARIA tabs with automatic activation: ←/→ move and select, Home/End jump. */
export function Tabs<Id extends string>({ label, tabs, active, onChange, idBase, className }: TabsProps<Id>): ReactElement {
  const refs = useRef(new Map<string, HTMLButtonElement>());
  const onKey = (event: KeyboardEvent) => {
    const index = tabs.findIndex((tab) => tab.id === active);
    let next = -1;
    if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
    else if (event.key === "ArrowLeft") next = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = tabs.length - 1;
    if (next < 0) return;
    event.preventDefault();
    const tab = tabs[next];
    if (!tab) return;
    onChange(tab.id);
    refs.current.get(tab.id)?.focus();
  };
  return (
    <div role="tablist" aria-label={label} className={className ?? "ins-tabs"} onKeyDown={onKey}>
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          id={`${idBase}-tab-${tab.id}`}
          aria-selected={tab.id === active}
          aria-controls={`${idBase}-panel-${tab.id}`}
          {...(tab.name === undefined ? {} : { "aria-label": tab.name })}
          tabIndex={tab.id === active ? 0 : -1}
          ref={(node) => {
            if (node) refs.current.set(tab.id, node);
            else refs.current.delete(tab.id);
          }}
          onClick={() => onChange(tab.id)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

export interface ChipSpec<Id extends string | number> {
  id: Id;
  label: ReactNode;
  name: string;
  disabled?: boolean;
  title?: string;
}

/** A single-choice chip row (`radiogroup`). ←/→ move the choice; disabled chips are skipped. */
export function ChipRadio<Id extends string | number>({
  label,
  chips,
  value,
  onChange,
}: {
  label: string;
  chips: ReadonlyArray<ChipSpec<Id>>;
  value: Id;
  onChange: (id: Id) => void;
}): ReactElement {
  const refs = useRef(new Map<Id, HTMLButtonElement>());
  const enabled = chips.filter((chip) => !chip.disabled);
  const onKey = (event: KeyboardEvent) => {
    const index = enabled.findIndex((chip) => chip.id === value);
    let next = -1;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") next = (index + 1) % enabled.length;
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = (index - 1 + enabled.length) % enabled.length;
    if (next < 0) return;
    event.preventDefault();
    const chip = enabled[next];
    if (!chip) return;
    onChange(chip.id);
    refs.current.get(chip.id)?.focus();
  };
  return (
    <div role="radiogroup" aria-label={label} className="ins-chips" onKeyDown={onKey}>
      {chips.map((chip) => (
        <button
          key={String(chip.id)}
          type="button"
          role="radio"
          className="ins-chip"
          aria-checked={chip.id === value}
          aria-disabled={chip.disabled === true ? true : undefined}
          aria-label={chip.name}
          title={chip.title ?? chip.name}
          tabIndex={chip.id === value ? 0 : -1}
          ref={(node) => {
            if (node) refs.current.set(chip.id, node);
            else refs.current.delete(chip.id);
          }}
          onClick={() => {
            if (!chip.disabled) onChange(chip.id);
          }}
        >
          {chip.label}
        </button>
      ))}
    </div>
  );
}

/** A switch with its state written next to it. */
export function Switch({
  label,
  checked,
  onChange,
  stateText,
  disabled,
}: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  stateText: string;
  disabled?: boolean;
}): ReactElement {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      className="ins-switch"
      disabled={disabled === true}
      onClick={() => onChange(!checked)}
    >
      <span className="ins-switch-track" aria-hidden="true" data-on={checked}>
        <span className="ins-switch-knob" />
      </span>
      <span>{label}</span>
      <span className="ins-note">{stateText}</span>
    </button>
  );
}
