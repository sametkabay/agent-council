import { useState, type CSSProperties } from "react";
import { BookOpen, Check, Download, Zap, Microscope, Plus } from "lucide-react";
import { translate, type Locale, type MessageKey } from "@/i18n";
import type { CouncilEvent } from "@/core/types";
import type { LazySummary, SessionRecord } from "@/storage/db";
import { Banner } from "@/ui/Banner";
import { Button } from "@/ui/Button";
import { useFlash } from "@/ui/useFlash";
import { formatSeconds } from "@/stage/liveView";
import { readerFromEvents } from "@/stage/readerView";
import { SeatReader } from "@/stage/SeatReader";
import { modelLabels } from "@/stage/agentNames";
import { agentColor, glyphChar } from "./glyphChars";
import { GlyphIcon } from "./glyphs";
import { numberFormat, seatName } from "./hallText";
import { hasScores } from "./stopped";
import { Markdown } from "./Markdown";
import type { AnswerView, ResultView } from "./resultView";

interface ResultScreenProps {
  locale: Locale;
  view: ResultView;
  record: SessionRecord;
  /** Shortens one non-winning answer. Resolves to what to remember for that seat. */
  onSummarize: (seat: number, text: string) => Promise<LazySummary>;
  onNew: () => void;
  /** Opens the session in the inspector and replay. */
  onInspect?: () => void;
  onExport?: () => void;
  /** Failed session: opens Settings → Models on the model that failed. Left out, the button is hidden. */
  onTestModel?: () => void;
  /** Model name per seat, for the winner card and the list. Empty names fall back to "Seat n". */
  seatNames?: readonly string[];
}

/** The seat's glyph, in its colour, next to its name: colour never stands alone. */
function Who({ locale, seat, names }: { locale: Locale; seat: number; names: readonly string[] | undefined }) {
  const t = (key: MessageKey, vars?: Record<string, string | number>) => translate(locale, key, vars);
  const name = seatName(names ?? [], seat, t);
  return (
    <span className="result-who" style={{ "--agent": agentColor(seat) } as CSSProperties}>
      <span className="result-who__glyph">
        <GlyphIcon seat={seat} size={18} />
      </span>
      <span className="visually-hidden">{glyphChar(seat)} </span>
      <span className="result-who__name" title={name}>
        {name}
      </span>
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

interface WinnerProps {
  locale: Locale;
  view: ResultView;
  winner: AnswerView;
  names: readonly string[] | undefined;
  onRead: (seat: number) => void;
}

function Winner({ locale, view, winner, names, onRead }: WinnerProps) {
  const t = (key: MessageKey, vars?: Record<string, string | number>) => translate(locale, key, vars);
  const summary = view.summary;
  return (
    <section className="panel winner result-card" aria-label={t("winner")} style={{ "--agent": agentColor(winner.seat) } as CSSProperties}>
      <h2>{t("winner")}</h2>
      <p className="meta result-meta">
        <Who locale={locale} seat={winner.seat} names={names} />
        <span>
          {t("otherRank", { rank: winner.rank, seat: winner.seat + 1 })} · {t("median", { n: winner.median })} · {t("borda", { n: winner.borda })}
        </span>
      </p>
      {view.why ? (
        <p className="why">
          <strong>{t("why")}:</strong> {view.why[locale]}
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
    </section>
  );
}

interface OtherProps {
  locale: Locale;
  answer: AnswerView;
  canSummarize: boolean;
  lazy: LazySummary | undefined;
  onSummarize: ResultScreenProps["onSummarize"];
  names: readonly string[] | undefined;
  onRead: (seat: number) => void;
}

function Other({ locale, answer, canSummarize, lazy, onSummarize, names, onRead }: OtherProps) {
  const t = (key: MessageKey, vars?: Record<string, string | number>) => translate(locale, key, vars);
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
    <details className="other">
      <summary>
        {t("otherRank", { rank: answer.rank, seat: answer.seat + 1 })} · <Who locale={locale} seat={answer.seat} names={names} /> ·{" "}
        {t("median", { n: answer.median })} · {t("borda", { n: answer.borda })}
      </summary>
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
    </details>
  );
}


/** "score 8" when the log has the seat's score (the latest scoring round), else "not scored". */
function stoppedScoreLabel(locale: Locale, events: readonly CouncilEvent[], seat: number): string {
  const score = readerFromEvents(events, seat).score;
  return score === null
    ? translate(locale, "stopped_notScored")
    : translate(locale, "reader_noteScore", { n: numberFormat(locale).format(score) });
}

export function ResultScreen({ locale, view, record, onSummarize, onNew, onInspect, onExport, onTestModel, seatNames }: ResultScreenProps) {
  const t = (key: MessageKey, vars?: Record<string, string | number>) => translate(locale, key, vars);
  const canSummarize = record.config.referee.profileId !== null;
  const [readerSeat, setReaderSeat] = useState<number | null>(null);
  // Seats with something to read: a winner and the others, or a stopped session's finished answers.
  const readable = [...(view.winner ? [view.winner.seat] : []), ...view.others.map((answer) => answer.seat), ...view.completed.map((item) => item.seat)].sort((a, b) => a - b);
  const readerData = readerSeat === null ? null : readerFromEvents(record.events, readerSeat);
  const models = modelLabels(seatNames ?? [], Math.max(view.progress.total, ...readable.map((seat) => seat + 1)));
  const readerSeconds = readerData === null ? null : formatSeconds(readerData.ms, locale);
  /** The export button shows a check for 1.2 s after a click (ui-ux-v2 §8.3). */
  const [exportedFlash, flashExport] = useFlash();
  return (
    <div className="result">
      <section className="panel">
        <h2>{t("result")}</h2>
        <p className="question">{view.question}</p>
      </section>

      {view.winner ? <Winner locale={locale} view={view} winner={view.winner} names={seatNames} onRead={setReaderSeat} /> : null}

      {view.stopped ? (
        <div className="result-failed result-stopped">
          <Banner
            tone="info"
            role="status"
            title={t("stopped_title", { n: view.progress.done, m: view.progress.total })}
            {...(onInspect
              ? {
                  action: (
                    <Button size="sm" icon={<Microscope size={16} />} onClick={onInspect}>
                      {t("stopped_replay")}
                    </Button>
                  ),
                }
              : {})}
          >
            {t(hasScores(record.events) ? "stopped_bodyScored" : "stopped_body")}
          </Banner>
        </div>
      ) : null}

      {view.stopped && view.completed.length > 0 ? (
        <section className="panel" aria-label={t("stopped_listTitle", { n: view.completed.length, m: view.progress.total })}>
          <h2>{t("stopped_listTitle", { n: view.completed.length, m: view.progress.total })}</h2>
          {view.completed.map((item) => (
            <details className="other" key={item.seat}>
              <summary>
                <Who locale={locale} seat={item.seat} names={seatNames} /> · {stoppedScoreLabel(locale, record.events, item.seat)}
              </summary>
              <Markdown>{item.text}</Markdown>
              <p className="result-read">
                <ReaderButton locale={locale} onRead={() => setReaderSeat(item.seat)} />
              </p>
            </details>
          ))}
        </section>
      ) : null}

      {view.status === "failed" && !view.stopped ? (
        <div className="result-failed">
          <Banner
            tone="danger"
            role="alert"
            title={t("failedTitle")}
            action={
              onInspect || onTestModel ? (
                <div className="result-failed__actions">
                  {onInspect ? (
                    <Button size="sm" icon={<Microscope size={16} />} onClick={onInspect}>
                      {t("failedDetails")}
                    </Button>
                  ) : null}
                  {onTestModel ? (
                    <Button size="sm" icon={<Zap size={16} />} onClick={onTestModel}>
                      {t("failedTestModel")}
                    </Button>
                  ) : null}
                </div>
              ) : undefined
            }
          >
            {view.failure?.message}
          </Banner>
        </div>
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
              names={seatNames}
              onRead={setReaderSeat}
            />
          ))}
        </section>
      ) : null}

      <div className="result-actions">
        <Button variant="primary" icon={<Plus size={16} />} onClick={onNew}>
          {t("newSession")}
        </Button>
        {onInspect ? (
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
          statusLabel={readerSeconds === null ? t("status_doneNoTime") : t("status_doneIn", { s: readerSeconds })}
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
