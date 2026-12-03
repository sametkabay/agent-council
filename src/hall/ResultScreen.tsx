import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import { BookOpen, Check, ChevronRight, Crown, Download, GitCompare, Info, Microscope, Play, Plus, Wrench } from "lucide-react";
import { translate, type Locale, type MessageKey } from "@/i18n";
import type { CouncilEvent } from "@/core/types";
import { DiffView } from "@/inspector/DiffView";
import type { LazySummary, SessionRecord } from "@/storage/db";
import { Banner } from "@/ui/Banner";
import { Button, IconButton } from "@/ui/Button";
import { Popover } from "@/ui/Popover";
import { useFlash } from "@/ui/useFlash";
import { formatMeasured } from "@/stage/liveView";
import { readerFromEvents } from "@/stage/readerView";
import { SeatReader } from "@/stage/SeatReader";
import { agentName, modelLabels } from "@/stage/agentNames";
import { shortenModelName } from "@/stage/modelName";
import { useMediaQuery } from "@/ui/useMediaQuery.ts";
import { agentColor, glyphChar } from "./glyphChars";
import { GlyphIcon } from "./glyphs";
import { numberFormat } from "./hallText";
import { hasScores } from "./stopped";
import { Markdown } from "./Markdown";
import { ResultPodium, type PodiumSeat } from "./ResultPodium";
import { TechnicalDetail } from "./TechnicalDetail";
import { technicalText } from "./failureText";
import type { AnswerView, ConsensusView, ResultView, WhyView } from "./resultView";

/** A model name next to a seat's name keeps at most this many characters; the full name sits in `title`. */
const WHO_MODEL_MAX = 30;
/** On a phone the answer row has the width of one column: the model name is cut shorter (AGE-196). */
const WHO_MODEL_MAX_NARROW = 16;
const PHONE_QUERY = "(max-width: 639px)";

interface ResultScreenProps {
  locale: Locale;
  view: ResultView;
  record: SessionRecord;
  /** Shortens one non-winning answer. Resolves to what to remember for that seat. */
  onSummarize: (seat: number, text: string) => Promise<LazySummary>;
  onNew: () => void;
  /** Failed or stopped session: goes on from where it stopped. Left out, the button is hidden. */
  onResume?: () => void;
  /** Opens the session in the inspector and replay (on the failed call, for a failed session). */
  onInspect?: () => void;
  onExport?: () => void;
  /** Failed session: opens Settings → Models on the model that failed. Left out, the button is hidden. */
  onTestModel?: () => void;
  /** Model name per seat, for the winner card and the list. Empty names leave the model line out. */
  seatNames?: readonly string[];
  /** The keys in use. The technical detail of a failure is redacted with them before it is shown or copied. */
  secrets?: () => readonly string[];
}

type Translator = (key: MessageKey, vars?: Record<string, string | number>) => string;

/**
 * A seat as the cards say it (ui-ux-v3 §3.1): its glyph in its colour, its own name ("Amber"), and its
 * model after it. The same name the live card and the podium use, so a seat is one person on every screen.
 */
function Who({ locale, seat, model }: { locale: Locale; seat: number; model: string | undefined }) {
  const name = agentName(locale, seat);
  const modelMax = useMediaQuery(PHONE_QUERY) ? WHO_MODEL_MAX_NARROW : WHO_MODEL_MAX;
  return (
    <span className="result-who" style={{ "--agent": agentColor(seat) } as CSSProperties}>
      <span className="result-who__glyph">
        <GlyphIcon seat={seat} size={18} />
      </span>
      <span className="visually-hidden">{glyphChar(seat)} </span>
      <span className="result-who__name">{name}</span>
      {model ? (
        <span className="result-who__model" title={model}>
          {shortenModelName(model, modelMax)}
        </span>
      ) : null}
    </span>
  );
}

function AiBadge({ locale }: { locale: Locale }) {
  return (
    <span className="badge" title={translate(locale, "aiSummaryHint")}>
      {translate(locale, "aiSummary")}
    </span>
  );
}

function FullText({ locale, text, open }: { locale: Locale; text: string; open?: boolean }) {
  return (
    <details open={open} className="full-text">
      <summary>{translate(locale, "fullText")}</summary>
      <Markdown>{text}</Markdown>
    </details>
  );
}

/** Opens an answer in the reader (ui-ux-v3 §3.5): the same reader the live stage and the replay use. */
function ReaderButton({ locale, onRead }: { locale: Locale; onRead: () => void }) {
  return (
    <Button size="sm" variant="ghost" icon={<BookOpen size={16} />} onClick={onRead}>
      {translate(locale, "reader_readerOpen")}
    </Button>
  );
}

/** "It got the highest score (8,7)." and its two cousins: only what the ranking says (B9). */
function whyText(why: WhyView, t: Translator, locale: Locale): string {
  const n = numberFormat(locale).format(why.median);
  if (why.kind === "top") return t("result_whyTop", { n });
  if (why.kind === "ranked") return t("result_whyRanked", { n, rank: why.rank });
  return t("result_whyTie", { n });
}

/** The winner's score and how far the judges agreed: a badge the eye finds without opening the inspector. */
function ConsensusBadge({ consensus, t, locale }: { consensus: ConsensusView; t: Translator; locale: Locale }) {
  const w = numberFormat(locale).format(Math.round(consensus.w * 100) / 100);
  return (
    <span className={`badge result-consensus result-consensus--${consensus.level}`} title={t("result_consensusTitle", { w, votes: consensus.votes })}>
      {consensus.level === "low" ? "◇" : "◆"} {t("result_consensus", { level: t(`insp_sc_${consensus.level}` as MessageKey) })}
    </span>
  );
}

/** The ⓘ next to "Why it won": what score and ranking score mean, the only place those words appear. */
function WhyHint({ t }: { t: Translator }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      label={t("result_whyHintLabel")}
      placement="bottom-start"
      trigger={
        <IconButton size="sm" label={t("result_whyHintLabel")} icon={<Info size={16} />} tooltip={false} />
      }
    >
      <p className="result-hint">{t("result_whyHint")}</p>
    </Popover>
  );
}

/**
 * "+42 / −18 words · 2 of 4 notes accepted": the line that stays visible when "What changed" is shut.
 * The count is out of the same notes the list below shows, so the two never disagree.
 */
function changesSummary(view: NonNullable<ResultView["changes"]>, t: Translator): string {
  const words = t("result_changesSummary", { added: view.added, removed: view.removed });
  const total = view.notes.length;
  if (total === 0) return words;
  return `${words} · ${total === 1 ? t("result_changesNotesOne", { n: view.accepted }) : t("result_changesNotes", { n: view.accepted, m: total })}`;
}

function SeatStatsTable({ view, t, locale, models }: { view: ResultView; t: Translator; locale: Locale; models: readonly string[] }) {
  const num = numberFormat(locale);
  const time = (ms: number | null) => formatMeasured(ms, locale) ?? t("result_statsNone");
  const words = view.seatStats.reduce((sum, stat) => sum + stat.words, 0);
  const anyTokens = view.seatStats.some((stat) => stat.tokens !== null);
  return (
    <details className="panel result-stats">
      <summary>
        <span className="result-stats__title">{t("result_stats")}</span>
        <span className="result-stats__sum">{t("result_statsSummary", { n: view.seatStats.length, words: num.format(words) })}</span>
      </summary>
      <div className="result-stats__scroll" role="region" aria-label={t("result_stats")} tabIndex={0}>
        <table className="result-stats__table">
          <thead>
            <tr>
              <th scope="col">{t("result_statsSeat")}</th>
              <th scope="col">{t("result_statsScore")}</th>
              <th scope="col">{t("result_statsWords")}</th>
              <th scope="col">{t("result_statsCalls")}</th>
              <th scope="col">{t("result_statsRetries")}</th>
              <th scope="col">{t("result_statsTime")}</th>
              <th scope="col">{t("result_statsAvg")}</th>
              <th scope="col">{t("result_statsTtft")}</th>
              {anyTokens ? <th scope="col">{t("result_statsTokens")}</th> : null}
            </tr>
          </thead>
          <tbody>
            {view.seatStats.map((stat) => (
              <tr key={stat.seat}>
                <th scope="row">
                  <Who locale={locale} seat={stat.seat} model={models[stat.seat]} />
                </th>
                <td>{stat.median === null ? t("result_statsNone") : num.format(stat.median)}</td>
                <td>{num.format(stat.words)}</td>
                <td>{stat.calls}</td>
                <td>{stat.retries}</td>
                <td>{time(stat.totalMs)}</td>
                <td>{time(stat.averageMs)}</td>
                <td>{time(stat.ttftMs)}</td>
                {anyTokens ? <td>{stat.tokens === null ? t("result_statsNone") : num.format(stat.tokens)}</td> : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

function Changes({ view, t, locale }: { view: NonNullable<ResultView["changes"]>; t: Translator; locale: Locale }) {
  return (
    <details className="result-changes">
      <summary>
        <GitCompare size={16} aria-hidden="true" />
        <span className="result-changes__title">{t("result_changes")}</span>
        <span className="result-changes__sum">{changesSummary(view, t)}</span>
      </summary>
      <DiffView before={view.draft} after={view.revised} label={t("reader_diffLabel")} t={t} />
      {view.notes.length > 0 ? (
        <>
          <h3 className="result-changes__notes">{t("result_changesNotesTitle")}</h3>
          <ul className="result-notes">
            {view.notes.map((note) => (
              <li key={`${note.round}-${note.fromSeat}`}>
                <strong>{t("result_changesFrom", { name: agentName(locale, note.fromSeat) })}</strong> · {t("reader_noteScore", { n: numberFormat(locale).format(note.score) })}
                {note.verdict ? <span className="result-notes__verdict"> · {t(`reader_verdict_${note.verdict}` as MessageKey)}</span> : null}
                <br />
                {note.text}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </details>
  );
}

interface WinnerProps {
  locale: Locale;
  view: ResultView;
  winner: AnswerView;
  model: string | undefined;
  onRead: (seat: number) => void;
}

function Winner({ locale, view, winner, model, onRead }: WinnerProps) {
  const t: Translator = (key, vars) => translate(locale, key, vars);
  const summary = view.summary;
  return (
    <section
      id={`result-answer-${winner.seat}`}
      tabIndex={-1}
      className={`panel winner result-card result-winner seat-tone seat-tone--${winner.seat % 6}`}
      aria-label={t("winner")}
    >
      <h2 className="result-winner__title">
        <Crown size={16} aria-hidden="true" />
        {t("winner")}
      </h2>
      <p className="meta result-meta">
        <Who locale={locale} seat={winner.seat} model={model} />
      </p>
      {view.consensus || view.winner ? (
        <p className="result-score">
          {view.winner ? <span>{t("result_winnerScore", { median: numberFormat(locale).format(winner.median), borda: numberFormat(locale).format(winner.borda) })}</span> : null}
          {view.consensus ? <ConsensusBadge consensus={view.consensus} t={t} locale={locale} /> : null}
        </p>
      ) : null}
      {view.why ? (
        <p className="why">
          <strong>{t("why")}:</strong> {whyText(view.why, t, locale)} <WhyHint t={t} />
        </p>
      ) : null}
      <p className="result-read">
        <ReaderButton locale={locale} onRead={() => onRead(winner.seat)} />
      </p>

      {summary.state === "completed" ? (
        <>
          <p className="result-strip">
            <AiBadge locale={locale} /> <span>{t("resultSummaryStrip")}</span>
          </p>
          <Markdown>{summary.text}</Markdown>
          <FullText locale={locale} text={winner.text} />
        </>
      ) : (
        <>
          {summary.state === "failed" ? (
            <p className="notice" role="note">
              <strong>{t("summaryNotUsed")}.</strong> {t("summaryNotUsedBody")}
            </p>
          ) : null}
          {summary.state === "skipped" && summary.reason === "no_model" && winner.long ? (
            <>
              <p className="notice" role="note">
                <strong>{t("noReferee")}.</strong> {t("noRefereeBody")}
              </p>
              <FullText locale={locale} text={winner.text} open />
            </>
          ) : (
            <Markdown>{winner.text}</Markdown>
          )}
        </>
      )}
      {view.changes ? <Changes view={view.changes} t={t} locale={locale} /> : null}
    </section>
  );
}

interface RowProps {
  id: string;
  seat: number;
  /** "#2": the place, for a scored answer. */
  place?: string;
  model: string | undefined;
  /** The score ("8,5") or "not scored", on the right of the line. */
  meta: string;
  open: boolean;
  onToggle: () => void;
  locale: Locale;
  children: ReactNode;
}

/**
 * One answer in a list (ui-ux-v3 §4.5, B10): a button with a chevron and "Read", so it plainly opens.
 * The first line is place, glyph and model; the score drops to a second line on a phone.
 */
function AnswerRow({ id, seat, place, model, meta, open, onToggle, locale, children }: RowProps) {
  const t: Translator = (key, vars) => translate(locale, key, vars);
  return (
    <div className={`answer-row seat-tone seat-tone--${seat % 6}`} id={id} data-open={open ? "true" : undefined}>
      <button type="button" className={place ? "answer-row__head" : "answer-row__head answer-row__head--bare"} aria-expanded={open} aria-controls={`${id}-body`} onClick={onToggle}>
        <ChevronRight className="answer-row__chevron" size={18} strokeWidth={2} aria-hidden="true" />
        {place ? <span className="answer-row__place">{place}</span> : null}
        <Who locale={locale} seat={seat} model={model} />
        <span className="answer-row__meta">{meta}</span>
        <span className="answer-row__read">{t("result_read")}</span>
      </button>
      <div id={`${id}-body`} className="answer-row__body" hidden={!open}>
        {children}
      </div>
    </div>
  );
}

interface OtherProps {
  locale: Locale;
  answer: AnswerView;
  canSummarize: boolean;
  lazy: LazySummary | undefined;
  onSummarize: ResultScreenProps["onSummarize"];
  model: string | undefined;
  open: boolean;
  onToggle: () => void;
  onRead: (seat: number) => void;
}

function Other({ locale, answer, canSummarize, lazy, onSummarize, model, open, onToggle, onRead }: OtherProps) {
  const t: Translator = (key, vars) => translate(locale, key, vars);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      await onSummarize(answer.seat, answer.text);
    } finally {
      setBusy(false);
    }
  };
  return (
    <AnswerRow
      id={`result-answer-${answer.seat}`}
      seat={answer.seat}
      place={`#${answer.rank}`}
      model={model}
      meta={numberFormat(locale).format(answer.median)}
      open={open}
      onToggle={onToggle}
      locale={locale}
    >
      {lazy?.ok ? (
        <>
          <p>
            <AiBadge locale={locale} />
          </p>
          <Markdown>{lazy.text}</Markdown>
          <FullText locale={locale} text={answer.text} />
        </>
      ) : (
        <>
          {lazy ? <p className="notice">{t("summaryFailed")}</p> : null}
          <Markdown>{answer.text}</Markdown>
          {canSummarize && answer.long ? (
            <Button size="sm" onClick={run} disabled={busy} loading={busy}>
              {busy ? t("summarizing") : t("summarize")}
            </Button>
          ) : null}
        </>
      )}
      <p className="result-read">
        <ReaderButton locale={locale} onRead={() => onRead(answer.seat)} />
      </p>
    </AnswerRow>
  );
}

/** "score 8" when the log has the seat's score (the latest scoring round), else "not scored". */
function stoppedScoreLabel(locale: Locale, events: readonly CouncilEvent[], seat: number): string {
  const score = readerFromEvents(events, seat).score;
  return score === null
    ? translate(locale, "stopped_notScored")
    : translate(locale, "reader_noteScore", { n: numberFormat(locale).format(score) });
}

/** "4 min 02 s" or "42 s": how long the session ran, from the log's own clock. */
function durationText(ms: number, t: Translator): string {
  const total = Math.max(1, Math.round(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return minutes === 0 ? t("result_durationShort", { s: seconds }) : t("result_duration", { m: minutes, s: String(seconds).padStart(2, "0") });
}

/** "today 14:20", "yesterday 09:05", or "29 Nov 2026, 14:20": when the session was made. */
function whenText(createdAt: number, locale: Locale, now: number): string {
  const tag = locale === "tr" ? "tr-TR" : "en-US";
  const time = new Intl.DateTimeFormat(tag, { hour: "2-digit", minute: "2-digit" }).format(createdAt);
  const day = (value: number) => new Date(value).setHours(0, 0, 0, 0);
  const apart = Math.round((day(createdAt) - day(now)) / 86_400_000);
  if (apart === 0 || apart === -1) return `${new Intl.RelativeTimeFormat(tag, { numeric: "auto" }).format(apart, "day")} ${time}`;
  return new Intl.DateTimeFormat(tag, { dateStyle: "medium", timeStyle: "short" }).format(createdAt);
}

/** The line under the question: agents, rounds, run time and day, only what the log knows. */
function metaLine(view: ResultView, record: SessionRecord, t: Translator, locale: Locale): string {
  const parts = [t("result_meta", { agents: view.agents, rounds: view.rounds })];
  if (view.durationMs !== null) parts.push(durationText(view.durationMs, t));
  if (Number.isFinite(record.createdAt) && record.createdAt > 0) parts.push(whenText(record.createdAt, locale, Date.now()));
  return parts.join(" · ");
}

/** The plain sentence of a failed session: whose call it was and what went wrong, in a few words. */
function failureLine(view: ResultView, t: Translator, locale: Locale, models: readonly string[]): string {
  const kind = view.reason?.kind ?? "other";
  const status = view.reason?.status ?? null;
  const word = t(`failReason_${kind}` as MessageKey);
  const reason = status === null ? word : t("result_failedStatus", { reason: word, status });
  if (!view.failedCall) return t("result_failedLineNoSeat", { reason });
  const seat = view.failedCall.seat;
  const model = models[seat];
  return t("result_failedLine", { who: model ? `${agentName(locale, seat)} · ${model}` : agentName(locale, seat), reason });
}

/** "Answer · Round 1": where in the session the failed call was. Empty when the log does not say. */
function failureWhere(view: ResultView, t: Translator): string {
  const call = view.failedCall;
  if (!call || call.phase === null || call.round === null) return "";
  return t("result_failedWhere", { phase: t(`insp_phase_${call.phase}` as MessageKey), n: call.round });
}

export function ResultScreen({ locale, view, record, onSummarize, onNew, onResume, onInspect, onExport, onTestModel, seatNames, secrets }: ResultScreenProps) {
  const t: Translator = (key, vars) => translate(locale, key, vars);
  const canSummarize = record.config.referee.profileId !== null;
  const [readerSeat, setReaderSeat] = useState<number | null>(null);
  const [opened, setOpened] = useState<ReadonlySet<number>>(new Set());
  const rootRef = useRef<HTMLDivElement>(null);
  // Seats with something to read: a winner and the others, or the answers a session got to before it ended.
  const readable = [...(view.winner ? [view.winner.seat] : []), ...view.others.map((answer) => answer.seat), ...view.completed.map((item) => item.seat)].sort((a, b) => a - b);
  const readerData = readerSeat === null ? null : readerFromEvents(record.events, readerSeat);
  const models = modelLabels(seatNames ?? [], Math.max(view.agents, view.progress.total, ...readable.map((seat) => seat + 1)));
  const readerTime = readerData === null ? null : formatMeasured(readerData.ms, locale);
  /** The export button shows a check for 1.2 s after a click (ui-ux-v2 §8.3). */
  const [exportedFlash, flashExport] = useFlash();
  const unfinished = view.status === "failed";
  const failedNow = unfinished && !view.stopped;

  const toggle = (seat: number) =>
    setOpened((current) => {
      const next = new Set(current);
      if (next.has(seat)) next.delete(seat);
      else next.add(seat);
      return next;
    });

  /** Pressing a seat on the podium opens its answer and brings it into view. */
  const goTo = (seat: number) => {
    setOpened((current) => (current.has(seat) ? current : new Set(current).add(seat)));
    const target = rootRef.current?.querySelector<HTMLElement>(`#result-answer-${seat}`);
    if (!target) return;
    target.scrollIntoView({ block: "start", behavior: "smooth" });
    (target.querySelector<HTMLElement>("button.answer-row__head") ?? target).focus({ preventScroll: true });
  };

  const podiumSeats: PodiumSeat[] = unfinished
    ? view.seats.map((outcome) => ({ seat: outcome.seat, rank: null, score: null, state: outcome.state }))
    : view.ranked.map((answer) => ({ seat: answer.seat, rank: answer.rank, score: answer.median, winner: answer.seat === view.winner?.seat }));
  const completedSeats = new Set(view.completed.map((item) => item.seat));

  const resumeButton = (primary: boolean) =>
    onResume ? (
      <Button size="sm" variant={primary ? "primary" : "secondary"} icon={<Play size={16} />} onClick={onResume} title={t("result_resumeHint")}>
        {t("result_resume")}
      </Button>
    ) : null;
  const newButton = (primary: boolean) => (
    <Button variant={primary ? "primary" : "secondary"} size="sm" icon={<Plus size={16} />} onClick={onNew}>
      {t("newSession")}
    </Button>
  );

  return (
    <div className="result" ref={rootRef} data-state={view.stopped ? "stopped" : unfinished ? "failed" : "completed"}>
      <span className="result-aurora" aria-hidden="true" />
      <header className="result-head">
        <p className="result-eyebrow">{t("result")}</p>
        <h2 className="result-question">{view.question}</h2>
        <p className="result-metaline">{metaLine(view, record, t, locale)}</p>
      </header>

      {view.stopped ? (
        <div className="result-failed result-stopped">
          <Banner tone="info" role="status" title={t("stopped_title", { n: view.progress.done, m: view.progress.total })}>
            <p className="result-failed__line">{t(hasScores(record.events) ? "stopped_bodyScored" : "stopped_body")}</p>
            <div className="result-failed__actions">
              {resumeButton(true)}
              {newButton(!onResume)}
              {onInspect ? (
                <Button size="sm" icon={<Microscope size={16} />} onClick={onInspect}>
                  {t("stopped_replay")}
                </Button>
              ) : null}
            </div>
          </Banner>
        </div>
      ) : null}

      {failedNow ? (
        <div className="result-failed">
          <Banner tone="danger" role="alert" title={t("result_failedTitle")}>
            <p className="result-failed__line">{failureLine(view, t, locale, models)}</p>
            {failureWhere(view, t) ? <p className="result-failed__where">{failureWhere(view, t)}</p> : null}
            <TechnicalDetail locale={locale} text={technicalText(view, secrets?.() ?? [])} />
            <div className="result-failed__actions">
              {resumeButton(!onTestModel)}
              {onTestModel ? (
                <Button size="sm" variant={onResume ? "secondary" : "primary"} icon={<Wrench size={16} />} onClick={onTestModel}>
                  {t("result_fixModel")}
                </Button>
              ) : null}
              {onInspect ? (
                <Button size="sm" icon={<Microscope size={16} />} onClick={onInspect}>
                  {t("result_openCall")}
                </Button>
              ) : null}
              {newButton(!onTestModel && !onResume)}
            </div>
          </Banner>
        </div>
      ) : null}

      {podiumSeats.length > 0 ? (
        <ResultPodium
          locale={locale}
          seats={podiumSeats}
          models={models}
          label={t(unfinished ? "result_podiumUnscored" : "result_podium")}
          canGo={(seat) => (unfinished ? completedSeats.has(seat) : true)}
          onGo={goTo}
          stopped={view.stopped}
        />
      ) : null}

      {view.winner ? <Winner locale={locale} view={view} winner={view.winner} model={models[view.winner.seat]} onRead={setReaderSeat} /> : null}

      {unfinished && view.completed.length > 0 ? (
        <section className="panel" aria-label={view.stopped ? t("stopped_listTitle", { n: view.completed.length, m: view.progress.total }) : t("result_completedTitle", { n: view.completed.length, m: view.progress.total })}>
          <h2>{view.stopped ? t("stopped_listTitle", { n: view.completed.length, m: view.progress.total }) : t("result_completedTitle", { n: view.completed.length, m: view.progress.total })}</h2>
          {view.completed.map((item) => (
            <AnswerRow
              key={item.seat}
              id={`result-answer-${item.seat}`}
              seat={item.seat}
              model={models[item.seat]}
              meta={stoppedScoreLabel(locale, record.events, item.seat)}
              open={opened.has(item.seat)}
              onToggle={() => toggle(item.seat)}
              locale={locale}
            >
              <Markdown>{item.text}</Markdown>
              <p className="result-read">
                <ReaderButton locale={locale} onRead={() => setReaderSeat(item.seat)} />
              </p>
            </AnswerRow>
          ))}
        </section>
      ) : null}

      {view.others.length > 0 ? (
        <section className="panel">
          <h2>{t("otherAnswers")}</h2>
          {view.others.map((answer) => (
            <Other
              key={answer.seat}
              locale={locale}
              answer={answer}
              canSummarize={canSummarize}
              lazy={record.lazy[String(answer.seat)]}
              onSummarize={onSummarize}
              model={models[answer.seat]}
              open={opened.has(answer.seat)}
              onToggle={() => toggle(answer.seat)}
              onRead={setReaderSeat}
            />
          ))}
        </section>
      ) : null}

      {!unfinished && view.seatStats.length > 0 ? <SeatStatsTable view={view} t={t} locale={locale} models={models} /> : null}

      <div className="result-actions">
        {!unfinished ? (
          <Button variant="primary" icon={<Plus size={16} />} onClick={onNew}>
            {t("newSession")}
          </Button>
        ) : null}
        {onInspect && !unfinished ? (
          <Button icon={<Microscope size={16} />} onClick={onInspect}>
            {t("resultInspect")}
          </Button>
        ) : null}
        {onExport ? (
          <Button variant="ghost" icon={exportedFlash ? <Check size={16} /> : <Download size={16} />} onClick={() => { onExport(); flashExport(); }}>
            {t("resultExport")}
          </Button>
        ) : null}
      </div>
      {readerSeat !== null && readerData !== null ? (
        <SeatReader
          open
          locale={locale}
          t={t}
          seat={readerSeat}
          count={readable.length}
          seats={readable}
          model={models[readerSeat] ?? ""}
          status="done"
          statusLabel={readerTime === null ? t("status_doneNoTime") : t("status_doneIn", { s: readerTime })}
          data={readerData}
          flowing={false}
          thoughtFlowing={false}
          onClose={() => setReaderSeat(null)}
          onSeat={setReaderSeat}
        />
      ) : null}
    </div>
  );
}
