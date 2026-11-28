import { useState, type CSSProperties } from "react";
import { Check, Download, Zap, Microscope, Plus } from "lucide-react";
import { translate, type Locale, type MessageKey } from "@/i18n";
import type { LazySummary, SessionRecord } from "@/storage/db";
import { Banner } from "@/ui/Banner";
import { Button } from "@/ui/Button";
import { useFlash } from "@/ui/useFlash";
import { agentColor, glyphChar } from "./glyphChars";
import { GlyphIcon } from "./glyphs";
import { seatName } from "./hallText";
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

interface WinnerProps {
  locale: Locale;
  view: ResultView;
  winner: AnswerView;
  names: readonly string[] | undefined;
}

function Winner({ locale, view, winner, names }: WinnerProps) {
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
}

function Other({ locale, answer, canSummarize, lazy, onSummarize, names }: OtherProps) {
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
    </details>
  );
}

export function ResultScreen({ locale, view, record, onSummarize, onNew, onInspect, onExport, onTestModel, seatNames }: ResultScreenProps) {
  const t = (key: MessageKey) => translate(locale, key);
  const canSummarize = record.config.referee.profileId !== null;
  /** The export button shows a check for 1.2 s after a click (ui-ux-v2 §8.3). */
  const [exportedFlash, flashExport] = useFlash();
  return (
    <div className="result">
      <section className="panel">
        <h2>{t("result")}</h2>
        <p className="question">{view.question}</p>
      </section>

      {view.winner ? <Winner locale={locale} view={view} winner={view.winner} names={seatNames} /> : null}

      {view.status === "failed" ? (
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
    </div>
  );
}
