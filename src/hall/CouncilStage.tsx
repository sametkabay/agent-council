import { Brain, ChevronDown, Crown } from "lucide-react";
import { useState, type CSSProperties, type ReactElement } from "react";
import { translate, type Locale, type MessageKey } from "@/i18n";
import { agentColor, glyphChar } from "./glyphChars";
import { GlyphIcon } from "./glyphs";
import { noteText, numberFormat, seatName, seatReadDetail, seatStateText, type Translate } from "./hallText";
import { statusText } from "@/stage/status";
import { seatLayout, type HallLayout, type HallLayoutResult, type SeatPlace } from "./geometry";
import { streamedAnswer, type SeatState, type StageState } from "./stage";
import { cardOffset, cardSize, plainText, seatPosition } from "./stageLayout";
import type { Speed } from "./tokens";
import { useAnnouncer } from "./useAnnouncer";

export interface CouncilStageProps {
  state: StageState;
  speed: Speed;
  /** `prefers-reduced-motion`: nothing moves, things fade in place. */
  reduced: boolean;
  locale: Locale;
  layout: HallLayout;
  /** Model name per seat. Empty names fall back to "Seat n". */
  seatNames: readonly string[];
  /** The referee model's name. `null` means no referee. */
  refereeName: string | null;
  /** The composer has not decided on a referee yet: the pill must not read "No referee". */
  refereePending?: boolean;
  /** Stretches the animation like `PACE` stretches the beat queue (live 1.25, replay 1). */
  pace?: number;
  /** Seat click: show that seat's calls in the inspector. Without it the seats are not interactive. */
  onSeat?: (seat: number) => void;
}

/** CSS time scale: 1 plays the design speed, a smaller one is faster, zero skips the motion. */
function timeScale(speed: Speed, reduced: boolean, pace: number): number {
  if (reduced || speed === "instant") return 0.001;
  return (speed === "2x" ? 0.5 : 1) * pace;
}

type CardState = "idle" | "thinking" | "reading" | "done" | "failed";

function cardState(seat: SeatState): CardState {
  if (seat.failed || seat.status === "failed") return "failed";
  if (seat.status === "writing") return "thinking";
  if (seat.status === "reading") return "reading";
  if (seat.status === "done" || seat.text !== null) return "done";
  return "idle";
}

function refereeLabel(state: StageState, refereeName: string | null, refereePending: boolean | undefined, t: Translate): string {
  if (refereeName !== null) return t("hallRefereeChip", { model: refereeName });
  if (state.referee !== "none") return t("hallReferee");
  return refereePending ? t("hallRefereeUnset") : t("hallNoReferee");
}

function Card({
  seat,
  state,
  cardTone,
  t,
  locale,
  thoughtOpen,
  onThought,
}: {
  seat: SeatState;
  state: CardState;
  cardTone: "dim" | "win" | null;
  t: Translate;
  locale: Locale;
  thoughtOpen: boolean;
  onThought: () => void;
}) {
  const text = seat.text === null ? "" : plainText(seat.text);
  // While a seat writes, the card shows the answer as it streams in; the finished text takes over.
  const streamed = state === "thinking" ? plainText(streamedAnswer(seat.stream)) : "";
  const thought = seat.thought.trim();
  const tally = seat.tally;
  const showThought = thoughtOpen && thought !== "";
  const body = showThought ? (
    <span className="cs-card-text cs-card-tail cs-card-thought" data-live={state === "thinking" ? "true" : undefined}>
      {thought}
    </span>
  ) : state === "idle" ? (
    <span className="cs-card-empty">{statusText("waiting", t)}</span>
  ) : state === "failed" && text === "" ? (
    <span className="cs-card-empty">{statusText("failed", t)}</span>
  ) : streamed !== "" ? (
    <span className="cs-card-text cs-card-tail" data-live="true">
      {streamed}
    </span>
  ) : text !== "" ? (
    <span className="cs-card-text" data-stale={state === "thinking" ? "true" : undefined}>
      {text}
    </span>
  ) : (
    <span className="cs-card-lines" aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  );
  return (
    <div
      className="cs-card"
      data-state={state}
      data-kind={seat.kind}
      data-tone={cardTone ?? undefined}
      // A new version or a first text starts the card's entrance again.
      key={`${seat.kind}-${seat.version}-${text === "" ? "empty" : "text"}`}
    >
      <span className="cs-card-head">
        <span className="cs-card-kind">{t(`hallKind_${seat.kind}` as MessageKey)}</span>
        {seat.version > 1 ? <span className="cs-card-version">{t("stageVersion", { n: seat.version })}</span> : null}
        {state === "thinking" && thought === "" ? <span className="cs-card-live">{statusText("thinking", t)}</span> : null}
        {state === "reading" ? <span className="cs-card-live">{seatStateText(seat, t)}</span> : null}
        {thought !== "" ? (
          <button
            type="button"
            className="cs-card-think"
            aria-expanded={thoughtOpen}
            data-live={state === "thinking" || state === "reading" ? "true" : undefined}
            onClick={onThought}
          >
            <Brain size={12} strokeWidth={2} aria-hidden="true" />
            <span className="cs-card-think-label">{t(state === "thinking" || state === "reading" ? "stageThoughtLive" : "stageThought")}</span>
            <ChevronDown size={12} strokeWidth={2} aria-hidden="true" />
          </button>
        ) : null}
      </span>
      {body}
      {tally ? (
        <span className="cs-card-tally">{t("hallDecisions", { accept: tally.accept, partial: tally.partial, reject: tally.reject })}</span>
      ) : null}
      {seat.score !== null ? (
        <span className="cs-card-score" aria-label={t("median", { n: numberFormat(locale).format(seat.score) })}>
          {numberFormat(locale).format(seat.score)}
        </span>
      ) : null}
    </div>
  );
}

function SeatItem({
  place,
  geo,
  seat,
  count,
  name,
  t,
  locale,
  winner,
  anyWinner,
  onSeat,
}: {
  place: SeatPlace;
  geo: HallLayoutResult;
  seat: SeatState;
  count: number;
  name: string;
  t: Translate;
  locale: Locale;
  winner: boolean;
  anyWinner: boolean;
  onSeat: ((seat: number) => void) | undefined;
}) {
  const [thoughtOpen, setThoughtOpen] = useState(false);
  const stateText = seatStateText(seat, t);
  const stateHint = seatReadDetail(seat, t);
  const label = t("hallSeatLabel", { n: place.seat + 1, glyph: glyphChar(place.seat), name, state: stateText });
  const pos = seatPosition(place, geo);
  const offset = cardOffset(place, geo, count);
  const status = seat.failed ? "failed" : seat.status;
  const style = {
    "--seat": place.seat,
    "--left": pos.left,
    "--top": pos.top,
    "--dx": offset.dx,
    "--dy": offset.dy,
    "--agent": agentColor(place.seat),
  } as CSSProperties;
  const avatar = (
    <>
      <GlyphIcon seat={place.seat} size={22} />
      {winner ? <Crown className="cs-crown" size={16} strokeWidth={2} aria-hidden="true" /> : null}
    </>
  );
  const cardTone = winner ? "win" : anyWinner ? "dim" : null;
  return (
    <li
      className="cs-seat"
      data-seat={place.seat}
      data-status={status}
      data-chip={place.chip}
      data-align={place.chipAlign}
      data-winner={winner ? "true" : undefined}
      style={style}
    >
      {onSeat ? (
        <button type="button" className="cs-avatar" aria-label={label} title={t("stageSeatOpen")} onClick={() => onSeat(place.seat)}>
          {avatar}
        </button>
      ) : (
        <span className="cs-avatar" role="img" aria-label={label}>
          {avatar}
        </span>
      )}
      <span className="cs-chip" aria-hidden="true">
        <span className="cs-chip-name" title={name}>
          {name}
        </span>
        <span className="cs-chip-state" title={stateHint || undefined}>
          {stateText}
        </span>
      </span>
      <Card
        seat={seat}
        state={cardState(seat)}
        cardTone={cardTone}
        t={t}
        locale={locale}
        thoughtOpen={thoughtOpen}
        onThought={() => setThoughtOpen((open) => !open)}
      />
    </li>
  );
}

/**
 * The stage (ui-ux-v2 §6): seats around a table, one idea card per seat. It is HTML and CSS, not a
 * canvas: the cards are real text, the seats are real buttons, and every motion is a transform or
 * an opacity so nothing around the stage shifts. It reads `StageState` and nothing else.
 */
export function CouncilStage(props: CouncilStageProps): ReactElement {
  const { state, speed, reduced, locale, layout, seatNames, refereeName, refereePending, onSeat } = props;
  const t: Translate = (key, vars) => translate(locale, key, vars);
  const geo = seatLayout(state.count, layout);
  const announced = useAnnouncer(state.notes, (note) => noteText(note, seatNames, locale, t));
  const scale = timeScale(speed, reduced, props.pace ?? 1);
  const winner = state.winnerSeat;
  const hasReferee = refereeName !== null || state.referee !== "none";
  const sceneStyle = {
    aspectRatio: layout === "wide" ? `${geo.width} / ${geo.height}` : undefined,
    "--cs-ratio": layout === "wide" ? `${geo.width / geo.height}` : undefined,
    "--cs-scale": scale,
    "--cs-card-w": layout === "wide" ? `${cardSize(state.count).width / geo.width}` : undefined,
    "--cs-av": `${((geo.seatRadius * 2) / geo.width) * 100}`,
  } as CSSProperties;

  return (
    <section
      className="cs"
      data-layout={layout}
      data-speed={speed}
      data-reduced={reduced}
      data-phase={state.phase}
      data-count={state.count}
      data-over={state.status === "completed" || state.status === "failed" ? "true" : undefined}
      aria-label={t("hallStage")}
    >
      <div className="cs-scene" style={sceneStyle}>
        <div className="cs-table" aria-hidden="true" />
        <div className="cs-referee" data-state={state.referee} data-present={hasReferee}>
          <span className="cs-referee-name" title={refereeName ?? undefined}>
            {refereeLabel(state, refereeName, refereePending, t)}
          </span>
          {state.referee === "writing" ? <span className="cs-referee-state">{t("hallRefereeWriting")}</span> : null}
        </div>
        <ol className="cs-seats" aria-label={t("hallMembers")}>
          {geo.seats.map((place) => (
            <SeatItem
              key={place.seat}
              place={place}
              geo={geo}
              seat={state.seats[place.seat] as SeatState}
              count={state.count}
              name={seatName(seatNames, place.seat, t)}
              t={t}
              locale={locale}
              winner={winner === place.seat}
              anyWinner={winner !== null}
              onSeat={onSeat}
            />
          ))}
        </ol>
        {state.banner ? (
          <div className="cs-banner" key={state.banner.id} aria-hidden="true">
            <strong>{t("hallRound", { round: state.banner.round, rounds: state.rounds })}</strong>
            {state.banner.round >= 2 ? <span>{t("hallRoundNext", { round: state.banner.round })}</span> : null}
          </div>
        ) : null}
      </div>
      <div className="cs-sr" role="status" aria-live="polite">
        {announced}
      </div>
    </section>
  );
}
