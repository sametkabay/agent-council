import { ChevronLeft, ChevronRight, Microscope } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type ReactElement } from "react";
import { glyphChar } from "@/hall/glyphChars";
import { GlyphIcon } from "@/hall/glyphs";
import { Markdown } from "@/hall/Markdown";
import { numberFormat, type Translate } from "@/hall/hallText";
import type { Locale, MessageKey } from "@/i18n";
import { DiffView } from "@/inspector/DiffView";
import { Tabs, type TabSpec } from "@/inspector/ui";
import { Button, IconButton } from "@/ui/Button";
import { Dialog } from "@/ui/Dialog";
import { FollowBox } from "./FollowBox";
import { agentName } from "./agentNames";
import type { ReaderData } from "./readerView";
import { StatusChip } from "./StatusChip";
import type { StatusKey } from "./status";

export type ReaderTab = "answer" | "diff" | "notes" | "thought";

const VERDICT_KEY = {
  accept: "reader_verdict_accept",
  partial: "reader_verdict_partial",
  reject: "reader_verdict_reject",
} as const satisfies Record<string, MessageKey>;

const VERDICT_MARK = { accept: "✓", partial: "≈", reject: "✕" } as const;

export interface SeatReaderProps {
  open: boolean;
  locale: Locale;
  t: Translate;
  /** The seat on show, and how many seats the table has (←/→ walk them in a ring). */
  seat: number;
  count: number;
  /** The seats ←/→ may land on, when some have nothing to read (a stopped session). Default: all of them. */
  seats?: readonly number[];
  /** The seat's model, in full (§3.5). Empty when the seat has none. */
  model: string;
  /** What the seat says about itself: the chip's state and word, from the same vocabulary as the card. */
  status: StatusKey;
  statusLabel: string;
  /** The seat's data, with the live stream laid over the events when there is one. */
  data: ReaderData;
  /** The answer text is still arriving: the box follows its last line. */
  flowing: boolean;
  /** The thought is still arriving. */
  thoughtFlowing: boolean;
  onClose: () => void;
  onSeat: (seat: number) => void;
  /** Opens the seat's calls in the inspector. Left out, the button is hidden. */
  onInspect?: (seat: number) => void;
}

/**
 * The reader (ui-ux-v3 §3.5): one seat's whole answer, large, in a dialog on a desktop and a full page on
 * a phone. Tabs: the answer (it keeps arriving while the seat writes), draft → revised, the notes the
 * answer received, and the thought. `←`/`→` move to the previous and next seat, `Esc` closes, and focus
 * goes back to the seat's card (the stage does that, since the card on show may not be the one that
 * opened it).
 */
export function SeatReader(props: SeatReaderProps): ReactElement {
  const { open, locale, t, seat, count, seats, model, status, statusLabel, data, flowing, thoughtFlowing, onClose, onSeat, onInspect } = props;
  const [picked, setPicked] = useState<ReaderTab>("answer");
  const agent = agentName(locale, seat);
  const hasDiff = data.draft !== null && data.revised !== null && data.draft !== data.revised;
  const hasNotes = data.notes.length > 0;
  const hasThought = data.thought.trim() !== "";
  const available: ReaderTab[] = ["answer", ...(hasDiff ? (["diff"] as const) : []), ...(hasNotes ? (["notes"] as const) : []), ...(hasThought ? (["thought"] as const) : [])];
  const tab = available.includes(picked) ? picked : "answer";
  const tabs: TabSpec<ReaderTab>[] = available.map((id) => ({
    id,
    label: t(id === "answer" ? "reader_tabAnswer" : id === "diff" ? "reader_tabDiff" : id === "notes" ? "reader_tabNotes" : "reader_tabThought"),
  }));
  const numbers = numberFormat(locale);

  const ring = seats && seats.length > 0 ? seats : Array.from({ length: count }, (_, index) => index);
  const step = (delta: number) => {
    const at = ring.indexOf(seat);
    const next = ring[(((at < 0 ? 0 : at) + delta) % ring.length + ring.length) % ring.length];
    if (next !== undefined) onSeat(next);
  };
  // ←/→ work wherever the focus is inside the dialog, its title bar included: a modal keeps the focus in it,
  // so one listener on the document, only while it is open, is enough. The latest `step` is read from a ref.
  const stepRef = useRef(step);
  useEffect(() => {
    stepRef.current = step;
  });
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      // The tab row owns the arrows for its own tabs.
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest("[role=tablist], input, textarea, select")) return;
      event.preventDefault();
      stepRef.current(event.key === "ArrowRight" ? 1 : -1);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  const title = model === "" ? agent : t("reader_title", { name: agent, model });
  const style = { "--agent-seat": seat } as CSSProperties;

  return (
    <Dialog open={open} onClose={onClose} title={title} closeLabel={t("reader_close")} size="lg" sheetOnPhone className="reader-dialog" flush>
      <div className={`reader seat-tone seat-tone--${seat % 6}`} data-testid="seat-reader" data-seat={seat} style={style}>
        <div className="reader__bar">
          <span className="reader__who">
            <span className="reader__avatar" aria-hidden="true">
              <GlyphIcon seat={seat} size={18} />
            </span>
            <span className="visually-hidden">{glyphChar(seat)}</span>
            <StatusChip status={status} label={statusLabel} />
            {data.score === null ? null : (
              <span className="score-badge" title={t("stage_scoreHint")}>
                <strong>{numbers.format(data.score)}</strong>
                <small>{t("stage_scoreLabel")}</small>
              </span>
            )}
          </span>
          <span className="reader__actions">
            {onInspect ? (
              <Button size="sm" variant="secondary" icon={<Microscope size={16} strokeWidth={1.75} />} onClick={() => onInspect(seat)}>
                {t("reader_inspect")}
              </Button>
            ) : null}
            {ring.length > 1 ? (
              <>
                <IconButton size="sm" label={t("reader_previous")} icon={<ChevronLeft size={16} strokeWidth={1.75} />} onClick={() => step(-1)} />
                <IconButton size="sm" label={t("reader_next")} icon={<ChevronRight size={16} strokeWidth={1.75} />} onClick={() => step(1)} />
              </>
            ) : null}
          </span>
        </div>

        {tabs.length > 1 ? <Tabs label={t("reader_tabs")} tabs={tabs} active={tab} onChange={setPicked} idBase="reader" className="reader__tabs ins-tabs" /> : null}

        <div className="reader__panel" role={tabs.length > 1 ? "tabpanel" : undefined} id={`reader-panel-${tab}`} aria-labelledby={tabs.length > 1 ? `reader-tab-${tab}` : undefined}>
          {tab === "answer" ? (
            data.text === "" ? (
              <p className="reader__empty">{t(status === "waiting" || status === "thinking" || status === "thinkingLong" ? "reader_writing" : "reader_noText")}</p>
            ) : (
              <FollowBox follow={flowing} jumpLabel={t("stage_jumpToEnd")} label={t("reader_answerLabel")} className="reader__box">
                <Markdown>{data.text}</Markdown>
              </FollowBox>
            )
          ) : null}
          {tab === "diff" && data.draft !== null && data.revised !== null ? (
            <div className="reader__diff">
              <p className="reader__legend">
                <span>{t("reader_draft")}</span>
                <span>{t("reader_revised")}</span>
              </p>
              <DiffView before={data.draft} after={data.revised} label={t("reader_diffLabel")} t={t} />
            </div>
          ) : null}
          {tab === "notes" ? (
            <div className="reader__notes">
              <p className="reader__intro">{t("reader_notesIntro")}</p>
              <ul>
                {data.notes.map((note) => (
                  <li key={`${note.round}-${note.fromSeat}`} className={`reader__note seat-tone seat-tone--${note.fromSeat % 6}`} data-verdict={note.verdict ?? "pending"}>
                    <p className="reader__note-head">
                      <GlyphIcon seat={note.fromSeat} size={14} />
                      <span className="visually-hidden">{glyphChar(note.fromSeat)}</span>
                      <strong>{t("reader_noteFrom", { name: agentName(locale, note.fromSeat) })}</strong>
                      <span className="reader__note-meta">
                        {t("reader_noteRound", { n: note.round })} · {t("reader_noteScore", { n: numbers.format(note.score) })}
                      </span>
                      <span className="reader__verdict" data-verdict={note.verdict ?? "pending"}>
                        {note.verdict === null ? null : <span aria-hidden="true">{VERDICT_MARK[note.verdict]} </span>}
                        {note.verdict === null ? t("reader_verdict_pending") : t(VERDICT_KEY[note.verdict])}
                      </span>
                    </p>
                    <p className="reader__note-text">{note.text}</p>
                    {note.reason ? (
                      <p className="reader__note-reason">
                        <span>{t("reader_reason")}: </span>
                        {note.reason}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {tab === "thought" ? (
            <FollowBox follow={thoughtFlowing} jumpLabel={t("stage_jumpToEnd")} label={t("reader_thoughtLabel")} className="reader__box reader__box--thought">
              <p className="reader__thought">{data.thought}</p>
            </FollowBox>
          ) : null}
        </div>
      </div>
    </Dialog>
  );
}
