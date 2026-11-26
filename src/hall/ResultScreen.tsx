import { motion } from "motion/react";
import { useState } from "react";
import { translate, type Locale, type MessageKey } from "@/i18n";
import type { LazySummary, SessionRecord } from "@/storage/db";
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
}

function Winner({ locale, view, winner }: WinnerProps) {
  const t = (key: MessageKey, vars?: Record<string, string | number>) => translate(locale, key, vars);
  const summary = view.summary;
  return (
    <motion.section layoutId="winner-paper" className="panel winner" aria-label={t("winner")}>
      <h2>{t("winner")}</h2>
      <p className="meta">
        {t("otherRank", { rank: winner.rank, seat: winner.seat + 1 })} ·{" "}
        {t("median", { n: winner.median })} · {t("borda", { n: winner.borda })}
      </p>
      {view.why ? (
        <p className="why">
          <strong>{t("why")}:</strong> {view.why[locale]}
        </p>
      ) : null}

      {summary.state === "completed" ? (
        <>
          <p>
            <AiBadge locale={locale} />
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
    </motion.section>
  );
}

interface OtherProps {
  locale: Locale;
  answer: AnswerView;
  canSummarize: boolean;
  lazy: LazySummary | undefined;
  onSummarize: ResultScreenProps["onSummarize"];
}

function Other({ locale, answer, canSummarize, lazy, onSummarize }: OtherProps) {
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
        {t("otherRank", { rank: answer.rank, seat: answer.seat + 1 })} ·{" "}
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
            <button type="button" onClick={run} disabled={busy}>
              {busy ? t("summarizing") : t("summarize")}
            </button>
          ) : null}
        </>
      )}
    </details>
  );
}

export function ResultScreen({ locale, view, record, onSummarize, onNew, onInspect, onExport }: ResultScreenProps) {
  const t = (key: MessageKey) => translate(locale, key);
  const canSummarize = record.config.referee.profileId !== null;
  return (
    <div className="result">
      <section className="panel">
        <h2>{t("result")}</h2>
        <p className="question">{view.question}</p>
      </section>

      {view.winner ? <Winner locale={locale} view={view} winner={view.winner} /> : null}

      {view.status === "failed" ? (
        <section className="panel notice" role="alert">
          <h2>{t("failedTitle")}</h2>
          <p>{view.failure?.message}</p>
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
            />
          ))}
        </section>
      ) : null}

      <div className="result-actions">
        <button type="button" className="primary" onClick={onNew}>
          {t("newSession")}
        </button>
        {onInspect ? (
          <button type="button" onClick={onInspect}>
            {t("resultInspect")}
          </button>
        ) : null}
        {onExport ? (
          <button type="button" onClick={onExport}>
            {t("resultExport")}
          </button>
        ) : null}
      </div>
    </div>
  );
}
