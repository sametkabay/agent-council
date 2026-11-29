import { Brain, CircleAlert, Clock, Crown, GitCompare, LoaderCircle, MessageSquare, PenLine, BookOpen, Scale, ScrollText, type LucideIcon } from "lucide-react";
import { useState, type CSSProperties, type ReactElement } from "react";
import { translate, type Locale, type MessageKey } from "@/i18n";
import { agentName, modelLabels } from "@/stage/agentNames";
import { SeatUnit } from "@/stage/SeatUnit";
import { StatusChip } from "@/stage/StatusChip";
import { TableCenter } from "@/stage/TableCenter";
import { cardKind, cardLines, seatStatusKey, tablePhase, type TablePhase } from "@/stage/liveView";
import { plainText } from "@/stage/plainText";
import type { StageMode } from "@/stage/stageMode";
import { useWaitedMs } from "@/stage/useWaitedMs";
import { glyphChar } from "./glyphChars";
import { noteText, numberFormat, seatReadDetail, seatStateText, type Translate } from "./hallText";
import { streamedAnswer, type SeatState, type StageState } from "./stage";
import type { Speed } from "./tokens";
import { useAnnouncer } from "./useAnnouncer";
import { formatElapsed } from "./useElapsed";

export interface CouncilStageProps {
  state: StageState;
  speed: Speed;
  /** `prefers-reduced-motion`: nothing moves, things fade in place. */
  reduced: boolean;
  locale: Locale;
  /** Ring (≥1024 px), two-column grid, or the phone's list. */
  mode: StageMode;
  /** Model name per seat. An empty name is a seat with no model yet. */
  seatNames: readonly string[];
  /** The referee model's name. `null` means no referee. */
  refereeName: string | null;
  /** The composer has not decided on a referee yet: the pill must not read "No referee". */
  refereePending?: boolean;
  /** Stretches the animation like `PACE` stretches the beat queue (live 1.25, replay 1). */
  pace?: number;
  /** Seat click: show that seat's calls in the inspector. Without it the seats are not interactive. */
  onSeat?: (seat: number) => void;
  /** A live session: the clock runs at the table's middle and a long wait turns "Still thinking". */
  live?: boolean;
  /** The run's clock in ms, live only. */
  elapsedMs?: number;
  /** The inspector sits beside the stage: narrower cards, one line fewer. */
  compact?: boolean;
  /** The composer's quiet preview: empty seats, one-line cards, no clock. */
  preview?: boolean;
}

/** CSS time scale: 1 plays the design speed, a smaller one is faster, zero skips the motion. */
function timeScale(speed: Speed, reduced: boolean, pace: number): number {
  if (reduced || speed === "instant") return 0.001;
  return (speed === "2x" ? 0.5 : 1) * pace;
}

const PHASE_ICON: Record<TablePhase, LucideIcon> = {
  ready: Clock,
  starting: LoaderCircle,
  thinking: Brain,
  writing: PenLine,
  reading: BookOpen,
  noting: MessageSquare,
  revising: GitCompare,
  scoring: Scale,
  summarizing: ScrollText,
  result: Crown,
  failed: CircleAlert,
};

const PHASE_KEY: Record<TablePhase, MessageKey> = {
  ready: "stage_phase_ready",
  starting: "stage_phase_starting",
  thinking: "status_thinking",
  writing: "status_writing",
  reading: "status_reading",
  noting: "stage_phase_noting",
  revising: "stage_phase_revising",
  scoring: "stage_phase_scoring",
  summarizing: "stage_phase_summarizing",
  result: "stage_phase_result",
  failed: "status_failed",
};

function refereeLabel(state: StageState, refereeName: string | null, refereePending: boolean | undefined, t: Translate): string {
  if (refereeName !== null) return t("hallRefereeChip", { model: refereeName });
  if (state.referee !== "none") return t("hallReferee");
  return refereePending ? t("hallRefereeUnset") : t("hallNoReferee");
}

interface SeatItemProps {
  seat: SeatState;
  state: StageState;
  agent: string;
  /** The model line (a duplicate carries "· 2"); empty for a seat with no model. */
  model: string;
  t: Translate;
  locale: Locale;
  mode: StageMode;
  lines: number;
  preview: boolean;
  waitedMs: number;
  winner: boolean;
  onSeat: ((seat: number) => void) | undefined;
}

function SeatItem({ seat, state, agent, model, t, locale, mode, lines, preview, waitedMs, winner, onSeat }: SeatItemProps): ReactElement {
  const [thoughtOpen, setThoughtOpen] = useState(false);
  const number = seat.seat + 1;
  const status = seatStatusKey(seat, waitedMs);
  const stateText = seatStateText(seat, t, locale, waitedMs);
  const stateHint = status === "done" && seat.ms === null ? t("status_noTime") : seatReadDetail(seat, t);
  // A seat with no model is an empty one in the composer's preview; in a session the name always has a model.
  const empty = preview && model === "";
  const heading = empty ? t("stage_seatEmpty", { n: number }) : agent;
  const label = t("hallSeatLabel", { n: number, glyph: glyphChar(seat.seat), name: empty ? heading : model === "" ? agent : `${agent} (${model})`, state: stateText });

  const text = seat.text === null ? "" : plainText(seat.text);
  const streamed = seat.status === "writing" ? plainText(streamedAnswer(seat.stream)) : "";
  const thought = seat.thought.trim();
  const showThought = thoughtOpen && thought !== "";
  const flowing = seat.status === "writing" || seat.status === "reading";
  const kind = cardKind(seat, state);

  let body: ReactElement;
  if (empty) body = <span className="live-hint">{t("stage_seatEmptyHint")}</span>;
  else if (showThought) {
    body = (
      <span className="live-text live-text--thought" data-live={flowing ? "true" : undefined}>
        {thought}
      </span>
    );
  } else if (status === "waiting") body = <span className="live-hint">{t("stage_waitingTurn")}</span>;
  else if (status === "failed" && text === "" && streamed === "") body = <span className="live-hint">{t("stage_failedBody")}</span>;
  else if (streamed !== "") {
    body = (
      <span className="live-text" data-live="true">
        {streamed}
      </span>
    );
  } else if (text !== "") {
    body = (
      <span className="live-text" data-stale={seat.status === "writing" ? "true" : undefined}>
        {text}
      </span>
    );
  } else {
    body = (
      <span className="live-lines" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
    );
  }

  const score = seat.score === null ? null : numberFormat(locale).format(seat.score);
  const kindText = kind.key === "answer" ? t("stage_kindAnswer", { n: kind.round }) : kind.key === "revising" ? t("stage_kindRevising", { n: kind.round }) : t("stage_kindRevised");
  const chip = (
    <span title={stateHint || undefined}>
      <StatusChip status={status} label={stateText} />
    </span>
  );

  return (
    <SeatUnit
      seat={seat.seat}
      name={heading}
      {...(model === "" || empty ? {} : { model })}
      status={chip}
      ring={status === "thinking" || status === "thinkingLong" || status === "reading"}
      layout={mode === "stack" ? "stack" : "ring"}
      {...(empty ? { avatarText: String(number) } : {})}
      avatarLabel={label}
      {...(onSeat ? { onOpen: () => onSeat(seat.seat), openTitle: t("stageSeatOpen") } : {})}
      crown={winner}
      lines={lines}
      empty={empty || (preview && status === "waiting")}
      active={status === "writing" || winner}
      failed={status === "failed"}
      follow={streamed !== "" || (showThought && flowing)}
      scrollable={!preview}
      jumpLabel={t("stage_jumpToEnd")}
      {...(preview ? {} : { kind: kindText })}
      {...(preview || thought === ""
        ? {}
        : {
            aside: (
              <button type="button" className="live-think" aria-expanded={thoughtOpen} data-live={flowing ? "true" : undefined} onClick={() => setThoughtOpen((open) => !open)}>
                <Brain size={14} strokeWidth={2} aria-hidden="true" />
                <span>{t(flowing ? "stageThoughtLive" : "stageThought")}</span>
                {flowing ? <i className="live-think__dot" aria-hidden="true" /> : null}
              </button>
            ),
          })}
      {...(preview
        ? {}
        : {
            foot:
              score === null ? null : (
                <span className="score-badge" title={t("stage_scoreHint")} aria-label={t("median", { n: score })}>
                  <strong>{score}</strong>
                  <small>{t("stage_scoreLabel")}</small>
                </span>
              ),
          })}
      testId={`seat-card-${seat.seat}`}
      unitTestId={`seat-unit-${seat.seat}`}
    >
      {body}
    </SeatUnit>
  );
}

/**
 * The stage (ui-ux-v3 §3, §4.3): a seat unit per seat around the table, and the table's middle. It is
 * HTML and CSS, not a canvas: the cards are real text, the avatars are real buttons, and every
 * motion is a transform or an opacity so nothing around the stage shifts. It reads `StageState`
 * and nothing else. The composer's preview, a live session and a replay all draw it.
 */
export function CouncilStage(props: CouncilStageProps): ReactElement {
  const { state, speed, reduced, locale, mode, seatNames, refereeName, refereePending, onSeat, live = false, elapsedMs, compact = false, preview = false } = props;
  const t: Translate = (key, vars) => translate(locale, key, vars);
  const announced = useAnnouncer(state.notes, (note) => noteText(note, seatNames, locale, t));
  const scale = timeScale(speed, reduced, props.pace ?? 1);
  const waited = useWaitedMs(state, live);
  const models = modelLabels(seatNames, state.count);
  const lines = cardLines({ count: state.count, compact, stack: mode === "stack", preview });
  const phase = tablePhase(state, live);
  const referee = <span title={refereeName ?? undefined}>{refereeLabel(state, refereeName, refereePending, t)}</span>;
  const showRound = !preview && phase !== "ready" && phase !== "starting";
  const center = (
    <TableCenter
      layout={mode === "ring" ? "table" : "strip"}
      phase={t(PHASE_KEY[phase])}
      icon={PHASE_ICON[phase]}
      {...(showRound ? { round: t("stage_round", { n: Math.max(1, state.round), m: state.rounds }) } : {})}
      {...(live && elapsedMs !== undefined ? { elapsed: formatElapsed(elapsedMs) } : {})}
      {...(mode === "ring" ? { foot: referee } : {})}
      testId="table-center"
    />
  );
  const style = { "--cs-scale": scale } as CSSProperties;

  return (
    <section
      className="cs"
      data-mode={mode}
      data-speed={speed}
      data-reduced={reduced}
      data-phase={state.phase}
      data-count={state.count}
      data-compact={compact}
      data-preview={preview ? "true" : undefined}
      data-over={state.status === "completed" || state.status === "failed" ? "true" : undefined}
      aria-label={t("hallStage")}
      style={style}
    >
      <div className="cs-scene">
        {mode === "ring" ? center : null}
        {mode === "ring" ? null : (
          <div className="cs-lead">
            {center}
            <p className="cs-referee">{referee}</p>
          </div>
        )}
        <ol className="stage-ring" data-seats={state.count} data-layout={mode} aria-label={t("hallMembers")}>
          {state.seats.map((seat) => (
            <li key={seat.seat} className="cs-seat" data-seat={seat.seat} data-status={seat.failed ? "failed" : seat.status} data-winner={state.winnerSeat === seat.seat ? "true" : undefined}>
              <SeatItem
                seat={seat}
                state={state}
                agent={agentName(locale, seat.seat)}
                model={models[seat.seat] ?? ""}
                t={t}
                locale={locale}
                mode={mode}
                lines={lines}
                preview={preview}
                waitedMs={waited[seat.seat] ?? 0}
                winner={state.winnerSeat === seat.seat}
                onSeat={onSeat}
              />
            </li>
          ))}
        </ol>
      </div>
      <div className="cs-sr" role="status" aria-live="polite">
        {announced}
      </div>
    </section>
  );
}
