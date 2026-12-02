import { Brain, CircleAlert, Clock, Crown, GitCompare, LoaderCircle, MessageSquare, PenLine, BookOpen, Scale, ScrollText, Square, type LucideIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactElement } from "react";
import type { CouncilEvent } from "@/core/types";
import { translate, type Locale, type MessageKey } from "@/i18n";
import { agentName, modelLabels } from "@/stage/agentNames";
import { SeatUnit } from "@/stage/SeatUnit";
import { StatusChip } from "@/stage/StatusChip";
import { TableCenter } from "@/stage/TableCenter";
import { cardKind, cardLines, seatStatusKey, stageStopped, tablePhase, type TablePhase } from "@/stage/liveView";
import { plainText } from "@/stage/plainText";
import { readerFromEvents, withLive } from "@/stage/readerView";
import { SeatReader } from "@/stage/SeatReader";
import type { StageMode } from "@/stage/stageMode";
import { useWaitedMs } from "@/stage/useWaitedMs";
import { glyphChar } from "./glyphChars";
import { failureReasonText, noteText, numberFormat, seatReadDetail, seatStateText, type Translate } from "./hallText";
import { streamedAnswer, type SeatState, type StageState } from "./stage";
import type { Speed } from "./tokens";
import { useAnnouncer } from "./useAnnouncer";
import { formatElapsed } from "./useElapsed";
import { Button } from "@/ui/Button";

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
  /**
   * The core events the stage has so far. The reader draws the draft, the notes a seat received and its
   * thought from them; the stage state alone only knows the latest text. Without them the reader still
   * opens, with the answer and the thought the stage has.
   */
  events?: readonly CouncilEvent[];
  /**
   * The seat whose reader is open. Given with `onReaderSeat`, the reader is the caller's (the status line opens
   * it too); without them the stage keeps its own.
   */
  readerSeat?: number | null;
  onReaderSeat?: (seat: number | null) => void;
  /** A failed seat's actions (ui-ux-v4 §4.1). */
  actions?: SeatActions;
}

/** What a failed seat's card can do: fix its model in Settings, show its call in the inspector, stop the run. */
export interface SeatActions {
  onFixModel?: (() => void) | undefined;
  onDetail?: ((call: string) => void) | undefined;
  onStop?: (() => void) | undefined;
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
  stopped: Square,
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
  stopped: "stage_phase_stopped",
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
  stopped: boolean;
  onSeat: ((seat: number) => void) | undefined;
  /** Opens the seat in the reader. Left out in the composer's preview. */
  onRead: ((seat: number) => void) | undefined;
  actions: SeatActions | undefined;
}

function SeatItem({ seat, state, agent, model, t, locale, mode, lines, preview, waitedMs, winner, stopped, onSeat, onRead, actions }: SeatItemProps): ReactElement {
  const [thoughtOpen, setThoughtOpen] = useState(false);
  const number = seat.seat + 1;
  const status = seatStatusKey(seat, waitedMs, stopped);
  const stateText = seatStateText(seat, t, locale, waitedMs, stopped);
  const stateHint = status === "done" && seat.ms === null ? t("status_noTime") : seatReadDetail(seat, t);
  // A seat with no model is an empty one in the composer's preview; in a session the name always has a model.
  const empty = preview && model === "";
  const heading = empty ? t("stage_seatEmpty", { n: number }) : agent;
  const label = t("hallSeatLabel", { n: number, glyph: glyphChar(seat.seat), name: empty ? heading : model === "" ? agent : `${agent} (${model})`, state: stateText });

  const text = seat.text === null ? "" : plainText(seat.text);
  // The cause of the last failed call, while the seat is retrying it. Nothing is shown once it has no cause to name.
  const retryReason = !preview && seat.retry !== null && seat.failure !== null ? failureReasonText(seat.failure, t) : null;
  // A failed seat keeps what its cut-short call streamed (not live any more), so the card does not go blank.
  const streamed = seat.status === "writing" || seat.status === "failed" ? plainText(streamedAnswer(seat.stream)) : "";
  const thought = seat.thought.trim();
  const showThought = thoughtOpen && thought !== "";
  const flowing = seat.status === "writing" || seat.status === "reading";
  const kind = cardKind(seat, state);
  // A card opens in the reader once there is something to read: an answer, or one on its way.
  const readable = !preview && onRead !== undefined && (text !== "" || streamed !== "");

  let body: ReactElement;
  if (empty) body = <span className="live-hint">{t("stage_seatEmptyHint")}</span>;
  else if (showThought) {
    body = (
      <span className="live-text live-text--thought" data-live={flowing ? "true" : undefined}>
        {thought}
      </span>
    );
  } else if (status === "waiting") body = <span className="live-hint">{t("stage_waitingTurn")}</span>;
  // A seat the user stopped while it was thinking has no text: it says so, and does not show loading bars (AGE-196 §4).
  else if ((status === "failed" || status === "stopped") && text === "" && streamed === "")
    body = <span className="live-hint">{t(status === "stopped" ? "stage_stoppedBody" : "stage_failedBody")}</span>;
  else if (streamed !== "") {
    body = (
      <span className="live-text" data-live={seat.status === "writing" ? "true" : undefined}>
        {streamed}
      </span>
    );
  } else if (retryReason !== null) {
    // A retry says why the call failed before it, over an earlier round's text: the reason stays until the next attempt answers (ui-ux-v4 §4.1).
    const attempt = seat.retry === null || seat.retryOf === null ? "" : `${t("log_attempt_of", { n: seat.retry, total: seat.retryOf })} · `;
    body = <span className="live-hint">{attempt}{retryReason}</span>;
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
  // A failed seat is not done: its card says what to do next, in the foot where the read button sits (ui-ux-v4 §4.1).
  const failure = !preview && status === "failed" && seat.failure !== null ? seat.failure : null;
  const failureActions =
    failure === null || actions === undefined ? undefined : (
      <span className="seat-actions">
        {actions.onFixModel ? (
          <Button variant="secondary" size="sm" onClick={actions.onFixModel}>
            {t("stage_actionFix")}
          </Button>
        ) : null}
        {actions.onDetail && failure.call !== null ? (
          <Button variant="ghost" size="sm" onClick={() => actions.onDetail?.(failure.call ?? "")}>
            {t("stage_actionDetail")}
          </Button>
        ) : null}
        {actions.onStop ? (
          <Button variant="ghost" size="sm" onClick={actions.onStop}>
            {t("stop_button")}
          </Button>
        ) : null}
      </span>
    );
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
      {...(failureActions === undefined ? {} : { actions: failureActions })}
      {...(readable ? { onRead: () => onRead(seat.seat), readLabel: t("reader_read"), readName: t("reader_open", { name: heading }) } : {})}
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
  const { state, speed, reduced, locale, mode, seatNames, refereeName, refereePending, onSeat, live = false, elapsedMs, compact = false, preview = false, events, actions } = props;
  const t: Translate = (key, vars) => translate(locale, key, vars);
  const announced = useAnnouncer(state.notes, (note) => noteText(note, seatNames, locale, t));
  const scale = timeScale(speed, reduced, props.pace ?? 1);
  const waited = useWaitedMs(state, live);
  const models = modelLabels(seatNames, state.count);
  const lines = cardLines({ count: state.count, compact, stack: mode === "stack", preview });
  const phase = tablePhase(state, live);
  const stopped = stageStopped(state);
  const root = useRef<HTMLElement | null>(null);
  const [ownReader, setOwnReader] = useState<number | null>(null);
  const readerSeat = props.readerSeat !== undefined ? props.readerSeat : ownReader;
  const setReaderSeat = props.onReaderSeat ?? setOwnReader;
  const lastRead = useRef(0);
  const wasReading = useRef(false);
  // The reader is closed once there is no seat to read (a new session cleared the table).
  const reading = readerSeat !== null && readerSeat < state.count ? readerSeat : null;
  const readerBase = useMemo(() => (reading === null ? null : readerFromEvents(events ?? [], reading)), [events, reading]);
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
  const readerSeatState = reading === null ? null : (state.seats[reading] ?? null);
  const reader = readerSeatState !== null && readerBase !== null ? withLive(readerBase, readerSeatState) : null;

  // The card that was on show when the reader closed takes the focus back: with ←/→ it is not the one that opened it.
  useEffect(() => {
    if (reading !== null) {
      wasReading.current = true;
      lastRead.current = reading;
      return;
    }
    if (!wasReading.current) return;
    wasReading.current = false;
    const unit = root.current?.querySelector(`.cs-seat[data-seat="${lastRead.current}"]`);
    // The card's own button when it has one, else the avatar: `querySelector` with both would pick the avatar, which comes first.
    (unit?.querySelector<HTMLElement>(".idea-card__read") ?? unit?.querySelector<HTMLElement>(".seat-unit__avatar"))?.focus();
  }, [reading]);

  return (
    <section
      ref={root}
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
                stopped={stopped}
                onSeat={onSeat}
                onRead={preview ? undefined : setReaderSeat}
                actions={actions}
              />
            </li>
          ))}
        </ol>
      </div>
      <div className="cs-sr" role="status" aria-live="polite">
        {announced}
      </div>
      {reading !== null && reader !== null && readerSeatState !== null ? (
        <SeatReader
          open
          locale={locale}
          t={t}
          seat={reading}
          count={state.count}
          model={models[reading] ?? ""}
          status={seatStatusKey(readerSeatState, waited[reading] ?? 0, stopped)}
          statusLabel={seatStateText(readerSeatState, t, locale, waited[reading] ?? 0, stopped)}
          data={reader.data}
          flowing={reader.flowing}
          thoughtFlowing={reader.thoughtFlowing}
          onClose={() => setReaderSeat(null)}
          onSeat={setReaderSeat}
          {...(onSeat
            ? {
                onInspect: (seat: number) => {
                  setReaderSeat(null);
                  onSeat(seat);
                },
              }
            : {})}
        />
      ) : null}
    </section>
  );
}
