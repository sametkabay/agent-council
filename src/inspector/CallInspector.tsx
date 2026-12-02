import { useMemo, useState, type ReactElement, type ReactNode } from "react";
import type { CouncilEvent } from "@/core/types";
import { DecisionSeal } from "@/hall/glyphs";
import { glyphChar } from "@/hall/glyphChars";
import { isCancelledCallMessage } from "@/hall/stopped";
import type { Locale } from "@/i18n";
import { buildCallView, type CallAttemptView, type CallView } from "./callView";
import { callRows, type CallStatus } from "./calls";
import { DiffView } from "./DiffView";
import { callExtras, sessionStats } from "./stats";
import { buildScoreMatrix, agreementLevel, revealedAuthors, tallyDecisions } from "./scoresView";
import { countRedacted } from "./marked";
import { formatDuration, formatPercent, numberFormatter, seatShort, type Translate } from "./format";
import { ChipRadio, CopyButton, Marked, PhaseTag, SeatTag, StatusBadge, Tabs, TextBlock, type TabSpec } from "./ui";
import { useUniqueId } from "./hooks";

export type CallTab = "prompt" | "stream" | "json" | "decisions" | "scores" | "metrics";

const TAB_IDS: readonly CallTab[] = ["prompt", "stream", "json", "decisions", "scores", "metrics"];

interface CallInspectorProps {
  events: readonly CouncilEvent[];
  call: string;
  seatNames: readonly string[];
  locale: Locale;
  t: Translate;
  onFilterLog: (call: string) => void;
}

function lastAttempt(view: CallView): CallAttemptView | null {
  return view.attempts.at(-1) ?? null;
}

function statusOf(events: readonly CouncilEvent[], call: string): CallStatus {
  return callRows(events).find((row) => row.call === call)?.status ?? "queued";
}

function Heading({ children }: { children: ReactNode }): ReactElement {
  return <h3 className="ins-h3">{children}</h3>;
}

function AttemptPicker({
  view,
  value,
  onChange,
  t,
}: {
  view: CallView;
  value: number;
  onChange: (att: number) => void;
  t: Translate;
}): ReactElement | null {
  if (view.attempts.length < 2) return null;
  return (
    <ChipRadio
      label={t("insp_json_attempts")}
      chips={view.attempts.map((attempt) => ({
        id: attempt.att,
        name: t("insp_attempt", { n: attempt.att }),
        label: t("insp_attemptShort", { n: attempt.att }),
      }))}
      value={value}
      onChange={onChange}
    />
  );
}

function PromptPanel({ view, t }: { view: CallView; t: Translate }): ReactElement {
  const [picked, setPicked] = useState<number | null>(null);
  const att = picked ?? lastAttempt(view)?.att ?? 0;
  const attempt = view.attempts.find((item) => item.att === att) ?? null;
  if (!attempt) return <p className="ins-empty">{t("insp_noPrompt")}</p>;
  const redacted = countRedacted(attempt.prompt);
  return (
    <div>
      <AttemptPicker view={view} value={att} onChange={setPicked} t={t} />
      <p className="ins-meta">
        <span className="ins-badge">{redacted > 0 ? t("insp_redactedCount", { n: redacted }) : t("insp_redacted")}</span>{" "}
        {t("insp_chars", { n: attempt.prompt.length })}
        {attempt.repair ? ` · ${t("insp_repairPrompt")}` : ""}
      </p>
      <TextBlock text={attempt.prompt} label={t("insp_promptRegion")} t={t} />
      <CopyButton text={attempt.prompt} t={t} />
    </div>
  );
}

/** The thought of an attempt, folded away from the answer. */
function ThoughtBlock({ text, t }: { text: string; t: Translate }): ReactElement {
  return (
    <details className="ins-thought">
      <summary>
        {t("insp_thought")} <span className="ins-note">· {t("insp_thoughtChars", { n: text.length })}</span>
      </summary>
      <TextBlock text={text} label={t("insp_thought")} t={t} />
    </details>
  );
}

function StreamPanel({ view, t }: { view: CallView; t: Translate }): ReactElement {
  const [picked, setPicked] = useState<number | null>(null);
  const att = picked ?? lastAttempt(view)?.att ?? 0;
  const attempt = view.attempts.find((item) => item.att === att) ?? null;
  const streamed = attempt && attempt.deltas.length > 0;
  // A log without trace keeps a cut-short call's reply only in its `call.failed`: shown as one piece.
  const partial = attempt && !streamed ? attempt.partial : null;
  return (
    <div>
      <AttemptPicker view={view} value={att} onChange={setPicked} t={t} />
      {attempt?.reasoning ? <ThoughtBlock text={attempt.reasoning} t={t} /> : null}
      {streamed && attempt ? (
        <>
          <p className="ins-meta">{t("insp_streamChunks", { n: attempt.deltas.length })}</p>
          <TextBlock text={attempt.streamed} label={t("insp_tab_stream")} t={t} />
          <p className="ins-note">{t("insp_streamNote")}</p>
        </>
      ) : partial !== null && attempt ? (
        <>
          <p className="ins-meta">{t(isCancelledCallMessage(attempt.error) ? "insp_streamPartialStopped" : "insp_streamPartialFailed")}</p>
          <TextBlock text={partial} label={t("insp_tab_stream")} t={t} />
        </>
      ) : (
        <>
          <p className="ins-meta">{t("insp_streamNone")}</p>
          {view.output.text !== null ? (
            <TextBlock text={view.output.text} label={t("insp_finalText")} t={t} />
          ) : (
            <p className="ins-empty">{t("insp_noText")}</p>
          )}
        </>
      )}
      {attempt?.raw ? (
        <details>
          <summary>{t("insp_rawOutput")}</summary>
          <TextBlock text={attempt.raw} label={t("insp_rawOutput")} t={t} />
        </details>
      ) : null}
      {attempt?.stderr ? (
        <details>
          <summary>{t("insp_stderr")}</summary>
          <TextBlock text={attempt.stderr} label={t("insp_stderr")} t={t} />
        </details>
      ) : null}
    </div>
  );
}

function JsonNode({ name, value }: { name: string | null; value: unknown }): ReactElement {
  const label = name === null ? "" : `${name}: `;
  if (value !== null && typeof value === "object") {
    const entries = Array.isArray(value) ? value.map((item, index) => [String(index), item] as const) : Object.entries(value);
    return (
      <li>
        <details open>
          <summary>
            {label}
            {Array.isArray(value) ? `array(${entries.length})` : "object"}
          </summary>
          <ul className="ins-tree">
            {entries.map(([key, item]) => (
              <JsonNode key={key} name={key} value={item} />
            ))}
          </ul>
        </details>
      </li>
    );
  }
  const kind = value === null ? "null" : typeof value;
  return (
    <li>
      {label}
      <span className="ins-json-value">{typeof value === "string" ? JSON.stringify(value) : String(value)}</span>
      <span className="ins-note"> {kind}</span>
    </li>
  );
}

function parsedOutput(view: CallView): unknown {
  const { output } = view;
  if (view.phase === "critique" && (output.votes.length > 0 || output.voterLabel !== null)) {
    return { voterLabel: output.voterLabel, votes: output.votes };
  }
  if (view.phase === "revise" && output.decisions.length > 0) return { decisions: output.decisions, diffRatio: output.diffRatio };
  return null;
}

function JsonPanel({ view, t, locale }: { view: CallView; t: Translate; locale: Locale }): ReactElement {
  const [mode, setMode] = useState<"tree" | "raw">("tree");
  const issues = view.parse.flatMap((step) => (step.kind === "failed" ? step.issues.map((issue) => ({ att: step.att, issue })) : []));
  const parsed = parsedOutput(view);
  const hasParse = view.parse.length > 0;
  const first = view.attempts[0];
  const last = lastAttempt(view);
  return (
    <div>
      <h3 className="ins-h3">{t("insp_json_title")}</h3>
      {!hasParse && parsed === null ? (
        <p className="ins-empty">{view.attempts.length > 0 && view.output.text === null ? t("insp_json_pending") : t("insp_json_empty")}</p>
      ) : null}
      {hasParse ? (
        <>
          <Heading>{t("insp_json_attempts")}</Heading>
          <ol className="ins-chain">
            {view.parse.map((step) => (
              <li key={step.seq} data-kind={step.kind}>
                <StatusBadge status={step.kind === "failed" ? "failed" : step.kind === "repair" ? "retry" : "done"} t={t} />{" "}
                <span>
                  {step.att === null ? "" : `${t("insp_attemptShort", { n: step.att })} `}
                  {t(`insp_parse_${step.kind}`)}
                </span>
              </li>
            ))}
          </ol>
          <Heading>{t("insp_json_issues", { n: issues.length })}</Heading>
          {issues.length === 0 ? (
            <p className="ins-ok">
              <StatusBadge status="done" t={t} /> {t("insp_json_noIssues")}
            </p>
          ) : (
            <ul className="ins-issues">
              {issues.map((item, index) => (
                <li key={index}>
                  <StatusBadge status="failed" t={t} /> <code>{item.issue}</code>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : null}
      {parsed !== null ? (
        <>
          <Heading>{t("insp_json_output")}</Heading>
          <ChipRadio
            label={t("insp_json_view")}
            chips={[
              { id: "tree", name: t("insp_json_tree"), label: t("insp_json_tree") },
              { id: "raw", name: t("insp_json_raw"), label: t("insp_json_raw") },
            ]}
            value={mode}
            onChange={(next) => setMode(next as "tree" | "raw")}
          />
          {mode === "tree" ? (
            <ul className="ins-tree ins-tree-root" aria-label={t("insp_json_output")}>
              <JsonNode name={null} value={parsed} />
            </ul>
          ) : (
            <TextBlock text={JSON.stringify(parsed, null, 2)} label={t("insp_json_output")} t={t} />
          )}
        </>
      ) : null}
      {view.repair && first && last ? (
        <>
          <Heading>{t("insp_json_repairDiff")}</Heading>
          <p className="ins-meta">
            {view.repair.reason === "" ? null : <>{t("insp_json_repairReason", { reason: view.repair.reason })} · </>}
            {t("insp_json_changed", { pct: formatPercent(view.repair.promptDiffRatio, locale) })}
          </p>
          {view.repair.failedIssues.length > 0 ? (
            <p className="ins-meta">
              {t("insp_json_failedIssues")} <code>{view.repair.failedIssues.join(", ")}</code>
            </p>
          ) : null}
          <DiffView before={first.prompt} after={last.prompt} label={t("insp_json_promptDiff")} t={t} />
          {view.repair.before !== null && view.repair.after !== null ? (
            <DiffView before={view.repair.before} after={view.repair.after} label={t("insp_json_rawDiff")} t={t} />
          ) : null}
        </>
      ) : null}
    </div>
  );
}

function DecisionsPanel({
  view,
  events,
  seatNames,
  t,
  locale,
}: {
  view: CallView;
  events: readonly CouncilEvent[];
  seatNames: readonly string[];
  t: Translate;
  locale: Locale;
}): ReactElement {
  const { decisions } = view.output;
  if (decisions.length === 0) return <p className="ins-empty">{t("insp_dec_empty")}</p>;
  const tally = tallyDecisions(decisions);
  const authors = view.round === null ? null : revealedAuthors(events, view.round - 1);
  return (
    <div>
      <p className="ins-tally" aria-label={t("insp_dec_summary")}>
        <span>✓ {tally.accept}</span> · <span>≈ {tally.partial}</span> · <span>✕ {tally.reject}</span>
      </p>
      <ul className="ins-decisions">
        {decisions.map((decision, index) => {
          const seat = authors?.[decision.targetLabel];
          return (
            <li key={index} data-verdict={decision.verdict}>
              <svg width="28" height="28" viewBox="-14 -14 28 28" aria-hidden="true" focusable="false">
                <DecisionSeal kind={decision.verdict} r={10} />
              </svg>
              <div>
                <p className="ins-dec-head">
                  <strong>{t(`insp_dec_${decision.verdict}`)}</strong> · {t("insp_dec_note", { n: index + 1 })} ·{" "}
                  <span>{decision.targetLabel}</span>
                  {seat === undefined ? null : (
                    <span>
                      {" "}
                      · {t("insp_dec_from", { name: `${glyphChar(seat)} ${seatNames[seat]?.trim() || seatShort(seat, t)}` })}
                    </span>
                  )}
                </p>
                <p className="ins-dec-reason">
                  <Marked text={decision.reason} t={t} />
                </p>
              </div>
            </li>
          );
        })}
      </ul>
      {view.output.diffRatio !== null ? (
        <p className="ins-meta">{t("insp_dec_changed", { pct: formatPercent(view.output.diffRatio, locale) })}</p>
      ) : null}
    </div>
  );
}

function ScoresPanel({
  view,
  events,
  seatNames,
  t,
  locale,
}: {
  view: CallView;
  events: readonly CouncilEvent[];
  seatNames: readonly string[];
  t: Translate;
  locale: Locale;
}): ReactElement {
  const scoreRound = view.round === null ? null : view.phase === "revise" ? view.round - 1 : view.phase === "critique" ? view.round : null;
  const matrix = scoreRound === null || scoreRound < 1 ? null : buildScoreMatrix(events, scoreRound);
  const numbers = numberFormatter(locale);
  const name = (seat: number) => `${glyphChar(seat)} ${seatNames[seat]?.trim() || seatShort(seat, t)}`;
  const label = (value: string) => {
    const seat = matrix?.revealed ? matrix.seatOf[value] : undefined;
    return seat === undefined ? value : `${value} → ${name(seat)}`;
  };
  if (view.output.votes.length === 0 && !matrix) return <p className="ins-empty">{t("insp_sc_none")}</p>;
  return (
    <div>
      {view.output.votes.length > 0 ? (
        <>
          <Heading>{t("insp_sc_votes")}</Heading>
          <ul className="ins-votes">
            {view.output.votes.map((vote, index) => (
              <li key={index}>
                <strong>{label(vote.targetLabel)}</strong>
                <span className="ins-score">{vote.score}</span>
                <span className="ins-bar" aria-hidden="true">
                  <span style={{ width: `${Math.max(0, Math.min(10, vote.score)) * 10}%` }} />
                </span>
                <span className="ins-vote-issue">
                  <Marked text={vote.issue} t={t} />
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {matrix ? (
        <>
          <Heading>{t("insp_sc_matrix")}</Heading>
          {!matrix.revealed ? <p className="ins-note">{t("insp_sc_hidden")}</p> : null}
          <div className="ins-scroll" role="region" aria-label={t("insp_sc_matrix")} tabIndex={0}>
            <table className="ins-matrix">
              <caption className="ins-sr">{t("insp_roundN", { n: matrix.round })}</caption>
              <thead>
                <tr>
                  <th scope="col">{t("insp_sc_judge")}</th>
                  {matrix.labels.map((item) => {
                    const seat = matrix.revealed ? matrix.seatOf[item] : undefined;
                    return (
                      <th key={item} scope="col" title={seat === undefined ? undefined : name(seat)}>
                        {item}
                        {seat === undefined ? null : <span className="ins-sub">{seatShort(seat, t)}</span>}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {matrix.rows.map((row) => (
                  <tr key={row.voterLabel}>
                    <th scope="row">
                      {row.voterLabel}
                      {matrix.revealed ? <span className="ins-sub">{seatShort(row.voterSeat, t)}</span> : null}
                    </th>
                    {row.cells.map((cell) => (
                      <td key={cell.label} data-self={cell.self} aria-label={cell.self ? t("insp_sc_self") : undefined}>
                        {cell.self ? <span className="ins-self">{t("insp_sc_self")}</span> : cell.score === null ? "—" : cell.score}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
              {matrix.revealed ? (
                <tfoot>
                  <tr>
                    <th scope="row">{t("insp_sc_median")}</th>
                    {matrix.median.map((item) => (
                      <td key={item.label}>{item.value === null ? "—" : numbers.format(item.value)}</td>
                    ))}
                  </tr>
                  <tr>
                    <th scope="row">{t("insp_sc_borda")}</th>
                    {matrix.borda.map((item) => (
                      <td key={item.label}>{item.value === null ? "—" : item.value}</td>
                    ))}
                  </tr>
                  <tr>
                    <th scope="row">{t("insp_sc_rank")}</th>
                    {matrix.labels.map((item) => (
                      <td key={item}>{matrix.rank.indexOf(item) + 1 || "—"}</td>
                    ))}
                  </tr>
                </tfoot>
              ) : null}
            </table>
          </div>
          {matrix.w !== null ? (
            <p className="ins-meta">
              {t("insp_sc_agreement", {
                level: `${agreementLevel(matrix.w) === "low" ? "◇" : "◆"} ${t(`insp_sc_${agreementLevel(matrix.w)}`)}`,
                w: numberFormatter(locale, 2).format(matrix.w),
              })}
            </p>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

function MetricsPanel({ view, events, call, t, locale }: { view: CallView; events: readonly CouncilEvent[]; call: string; t: Translate; locale: Locale }): ReactElement {
  const extras = callExtras(events, call);
  const stats = useMemo(() => sessionStats(events), [events]);
  const m = view.metrics;
  const usage = extras.usage;
  const numbers = numberFormatter(locale, 0);
  const cards: Array<[string, string, string?]> = [
    [t("insp_m_latency"), formatDuration(m.durationMs, locale)],
    [t("insp_m_ttft"), extras.ttftMs === null ? "—" : formatDuration(extras.ttftMs, locale), extras.ttftMs === null ? t("insp_m_ttftNone") : undefined],
    [
      t("insp_m_usage"),
      usage === null ? "—" : t("insp_m_usageValue", { input: usage.input === null ? "—" : numbers.format(usage.input), output: usage.output === null ? "—" : numbers.format(usage.output), total: usage.total === null ? "—" : numbers.format(usage.total) }),
      usage === null ? t("insp_m_usageNone") : undefined,
    ],
    [t("insp_m_finish"), extras.finish ?? "—"],
    [t("insp_m_exit"), extras.exitCode === null ? "—" : String(extras.exitCode)],
    [t("insp_m_attempts"), `${m.attempts}`],
    [t("insp_m_retries"), `${m.retries}`],
    [t("insp_m_repairs"), `${m.repairs}`],
    [t("insp_m_chars"), m.chars === null ? "—" : numbers.format(m.chars)],
    [t("insp_m_adapter"), extras.adapter === null ? "—" : `${extras.adapter}${extras.model ? ` · ${extras.model}` : ""}`],
  ];
  const scale = Math.max(stats.slowestMs ?? 0, m.durationMs ?? 0, 1);
  const bars: Array<[string, number | null]> = [
    [t("insp_m_thisCall"), m.durationMs],
    [t("insp_m_median"), stats.medianMs],
    [t("insp_m_slowest"), stats.slowestMs],
  ];
  return (
    <div>
      <dl className="ins-cards">
        {cards.map(([label, value, note]) => (
          <div key={label} className="ins-card">
            <dt>{label}</dt>
            <dd>{value}</dd>
            {note ? <dd className="ins-note">{note}</dd> : null}
          </div>
        ))}
      </dl>
      <Heading>{t("insp_m_compare")}</Heading>
      <ul className="ins-compare">
        {bars.map(([label, value]) => (
          <li key={label}>
            <span>{label}</span>
            <span className="ins-bar" aria-hidden="true">
              <span style={{ width: `${value === null ? 0 : Math.round((value / scale) * 100)}%` }} />
            </span>
            <span>{formatDuration(value, locale)}</span>
          </li>
        ))}
      </ul>
      <Heading>{t("insp_m_phaseTotals")}</Heading>
      <div className="ins-scroll" role="region" aria-label={t("insp_m_phaseTotals")} tabIndex={0}>
        <table className="ins-table">
          <thead>
            <tr>
              <th scope="col" />
              <th scope="col">{t("insp_m_calls")}</th>
              <th scope="col">{t("insp_m_retries")}</th>
              <th scope="col">{t("insp_m_avg")}</th>
              <th scope="col">{t("insp_m_tokens")}</th>
            </tr>
          </thead>
          <tbody>
            {stats.phases.map((row) => (
              <tr key={row.phase}>
                <th scope="row">
                  <PhaseTag phase={row.phase} t={t} />
                </th>
                <td>{row.calls}</td>
                <td>{row.retries}</td>
                <td>{formatDuration(row.averageMs, locale)}</td>
                <td>
                  {row.tokens === null ? "—" : numbers.format(row.tokens)}
                  {row.split ? <div className="ins-note">{t("insp_m_tokensSplit", { input: numbers.format(row.split.input), output: numbers.format(row.split.output) })}</div> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** The six tabs of one call. Read-only: nothing here starts a call or reaches a provider. */
export function CallInspector({ events, call, seatNames, locale, t, onFilterLog }: CallInspectorProps): ReactElement {
  const [tab, setTab] = useState<CallTab>("prompt");
  const idBase = useUniqueId("ins-call");
  const view = useMemo(() => buildCallView(events, call), [events, call]);
  const status = useMemo(() => statusOf(events, call), [events, call]);
  if (!view) return <p className="ins-empty">{t("insp_noCallSelected")}</p>;
  const seatName = typeof view.seat === "number" ? seatNames[view.seat]?.trim() : "";
  const tabs: TabSpec<CallTab>[] = TAB_IDS.map((id) => ({ id, label: t(`insp_tab_${id}`) }));
  const lastAtt = lastAttempt(view)?.att ?? null;
  return (
    <section className="ins-call-view" aria-label={t("insp_tabsLabel")}>
      <header className="ins-call-head">
        <p className="ins-call-title">
          <SeatTag seat={view.seat} t={t} />
          {seatName ? <span className="ins-name"> {seatName}</span> : null}
          {" · "}
          <PhaseTag phase={view.phase} t={t} />
          {view.round === null ? "" : ` · ${t("insp_roundN", { n: view.round })}`}
          {lastAtt === null ? "" : ` · ${t("insp_attempt", { n: lastAtt })}`}{" "}
          <StatusBadge status={status} t={t} />
        </p>
        <button type="button" className="ins-btn" onClick={() => onFilterLog(call)}>
          {t("insp_filterToCall")}
        </button>
      </header>
      <Tabs label={t("insp_tabsLabel")} tabs={tabs} active={tab} onChange={setTab} idBase={idBase} className="ins-tabs ins-call-tabs" />
      <div role="tabpanel" id={`${idBase}-panel-${tab}`} aria-labelledby={`${idBase}-tab-${tab}`} className="ins-panel">
        {tab === "prompt" ? <PromptPanel key={call} view={view} t={t} /> : null}
        {tab === "stream" ? <StreamPanel key={call} view={view} t={t} /> : null}
        {tab === "json" ? <JsonPanel view={view} t={t} locale={locale} /> : null}
        {tab === "decisions" ? <DecisionsPanel view={view} events={events} seatNames={seatNames} t={t} locale={locale} /> : null}
        {tab === "scores" ? <ScoresPanel view={view} events={events} seatNames={seatNames} t={t} locale={locale} /> : null}
        {tab === "metrics" ? <MetricsPanel view={view} events={events} call={call} t={t} locale={locale} /> : null}
      </div>
    </section>
  );
}
