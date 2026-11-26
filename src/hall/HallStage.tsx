import { animate, AnimatePresence, motion, useAnimationControls } from "motion/react";
import { useEffect, useRef, useState, type ReactElement } from "react";
import { translate, type Locale, type MessageKey } from "@/i18n";
import { agentColor, glyphChar } from "./glyphChars";
import { DecisionSeal, GlyphIcon, GlyphShape, RefereeMark, type SealKind } from "./glyphs";
import { noteText, numberFormat, seatName, seatStateText, type Translate } from "./hallText";
import {
  overlayPosition,
  seatLayout,
  type HallLayout,
  type HallLayoutResult,
  type SeatPlace,
} from "./geometry";
import { Markdown } from "./Markdown";
import type { Note, SeatState, StageState } from "./stage";
import { BEAT, ease, seconds, spring, type Speed } from "./tokens";

export interface HallStageProps {
  state: StageState;
  speed: Speed;
  /** `prefers-reduced-motion`: nothing flies, things fade in place for 150 ms. */
  reduced: boolean;
  locale: Locale;
  layout: HallLayout;
  /** Model name per seat. Empty names fall back to "Seat n". */
  seatNames: readonly string[];
  /** The referee model's name. `null` means no referee. */
  refereeName: string | null;
  /** The setup form has not decided on a referee yet: the chip must not read "No referee". */
  refereePending?: boolean;
  calls?: number;
  demo?: boolean;
  /** Plays everything that is queued at once. Shown while a session runs. */
  onSkip?: () => void;
  /** Scene and cards only: the replay shell draws the status line and the standing itself. */
  bare?: boolean;
}

interface Ctx {
  geo: HallLayoutResult;
  speed: Speed;
  reduced: boolean;
  /** Ornaments (pen, gavel, shuffle sway, score count) only play at 1×. */
  full: boolean;
  /** Seconds for a 1× duration in ms. */
  d: (ms: number) => number;
}

/** Phase announcements, joined so a burst of changes is read once a second at most. */
function useAnnouncer(notes: readonly Note[], text: (note: Note) => string): string {
  const [spoken, setSpoken] = useState("");
  const seen = useRef(notes.at(-1)?.id ?? 0);
  const last = useRef(0);
  const buffer = useRef<string[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const textRef = useRef(text);
  useEffect(() => {
    textRef.current = text;
  });

  useEffect(() => {
    const newest = notes.at(-1)?.id ?? 0;
    if (newest < seen.current) seen.current = 0;
    const fresh = notes.filter((note) => note.id > seen.current);
    if (fresh.length === 0) return;
    seen.current = newest;
    buffer.current.push(...fresh.map((note) => textRef.current(note)));
    if (timer.current !== undefined) return;
    const wait = Math.max(0, 1000 - (Date.now() - last.current));
    timer.current = setTimeout(() => {
      timer.current = undefined;
      last.current = Date.now();
      setSpoken(buffer.current.splice(0).join(". "));
    }, wait);
  }, [notes]);

  useEffect(
    () => () => {
      if (timer.current !== undefined) clearTimeout(timer.current);
    },
    [],
  );
  return spoken;
}

function ScoreValue({ value, locale, play, delay }: { value: number; locale: Locale; play: boolean; delay: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const node = ref.current;
    const fmt = numberFormat(locale);
    if (!node) return;
    if (!play) {
      node.textContent = fmt.format(value);
      return;
    }
    const run = animate(0, value, {
      duration: 0.6,
      delay,
      ease: ease.out,
      onUpdate: (current) => {
        node.textContent = fmt.format(current);
      },
    });
    return () => run.stop();
  }, [value, locale, play, delay]);
  return <span ref={ref}>{numberFormat(locale).format(value)}</span>;
}

function sealKinds(seat: SeatState): SealKind[] {
  if (!seat.tally) return [];
  const kinds: SealKind[] = [
    ...Array<SealKind>(seat.tally.accept).fill("accept"),
    ...Array<SealKind>(seat.tally.partial).fill("partial"),
    ...Array<SealKind>(seat.tally.reject).fill("reject"),
  ];
  return kinds.slice(0, 6);
}

interface PaperProps {
  ctx: Ctx;
  place: SeatPlace;
  seat: SeatState;
  hidden: boolean;
}

function Paper({ ctx, place, seat, hidden }: PaperProps) {
  const { geo, reduced, full, d } = ctx;
  const { width: w, height: h } = geo.paper;
  const stack = seat.seat;
  const where =
    seat.paper === "deck"
      ? { x: geo.deck.x + 2 * stack, y: geo.deck.y - 2 * stack, rotate: 0, scale: 0.9, opacity: 1 }
      : seat.paper === "home"
        ? { x: place.paperAt.x, y: place.paperAt.y, rotate: place.tilt, scale: 1, opacity: 1 }
        : { x: place.paperAt.x, y: place.paperAt.y, rotate: place.tilt, scale: 0.85, opacity: 0 };
  const target = hidden ? { ...where, opacity: 0 } : where;
  const flight = { duration: d(BEAT.collect), delay: d(BEAT.collectStagger * stack), ease: ease.inOut };
  const transition = reduced
    ? { x: { duration: 0 }, y: { duration: 0 }, rotate: { duration: 0 }, scale: { duration: 0 }, opacity: { duration: 0.15 } }
    : { ...flight, opacity: { duration: d(BEAT.write) } };
  const writing = seat.status === "writing" && seat.paper === "home";
  const done = seat.sealed;
  const flip = useAnimationControls();
  useEffect(() => {
    if (seat.version > 1 && full) void flip.start({ scaleX: [1, 0, 1], transition: { duration: d(BEAT.flip), times: [0, 0.5, 1] } });
  }, [seat.version, full, flip, d]);

  const margin = seat.kind === "critique";
  const left = -w / 2 + (margin ? 15 : 9);
  const lineWidth = w - (margin ? 24 : 18);
  const lineY = (index: number) => -h / 2 + 15 + (index * (h - 30)) / 4;
  const typed = seat.typed;
  const fill = (index: number): number => {
    if (done) return 1;
    if (typed !== null) return Math.min(1, Math.max(0, (typed - index * 220) / 220));
    return writing && full && index < 4 ? 1 : 0;
  };
  const fillTransition = (index: number) => {
    if (reduced) return { scaleX: { duration: 0 }, opacity: { duration: 0.15 } };
    if (done) return { duration: d(180), ease: "linear" as const };
    if (typed !== null) return { duration: 0.25, ease: "linear" as const };
    return { duration: 1.2, delay: index * 1.2, ease: "linear" as const };
  };
  const marks = sealKinds(seat);

  return (
    <motion.g
      key={reduced ? seat.paper : "paper"}
      className="hs-paper"
      data-seat={seat.seat}
      data-place={seat.paper}
      style={{ transformBox: "fill-box", transformOrigin: "center" }}
      initial={reduced ? { ...target, opacity: 0 } : { ...where, opacity: 0, scale: 0.85 }}
      animate={target}
      transition={transition}
    >
      <motion.g animate={flip} style={{ transformBox: "fill-box", transformOrigin: "center" }}>
        <rect x={-w / 2 + 2} y={-h / 2 + 2} width={w} height={h} rx={4} fill="var(--c-line-soft)" />
        <rect x={-w / 2} y={-h / 2} width={w} height={h} rx={4} fill="var(--c-paper)" stroke="var(--c-line)" strokeWidth={1.5} />
        {margin ? (
          <path d={`M${-w / 2 + 6} ${-h / 2 + 4} V${h / 2 - 4} M${-w / 2 + 9} ${-h / 2 + 4} V${h / 2 - 4}`} stroke="var(--c-line)" strokeWidth={1} fill="none" />
        ) : null}
        {[0, 1, 2, 3, 4].map((index) => (
          <g key={index}>
            <rect x={left} y={lineY(index) - 1.5} width={lineWidth} height={3} rx={1.5} fill="var(--c-line-soft)" opacity={0.5} />
            <motion.rect
              x={left}
              y={lineY(index) - 1.5}
              width={lineWidth}
              height={3}
              rx={1.5}
              fill={agentColor(seat.seat)}
              style={{ transformBox: "fill-box", transformOrigin: "left" }}
              initial={false}
              animate={reduced ? { scaleX: 1, opacity: fill(index) > 0 ? 1 : 0 } : { scaleX: fill(index), opacity: 1 }}
              transition={fillTransition(index)}
            />
          </g>
        ))}
        {writing && full && typed === null ? (
          <g transform={`translate(${left + lineWidth * 0.4} ${lineY(1)})`}>
            <g className="hs-pen">
              <path d="M0 0 L9 -11 L12 -8 L3 3 Z" fill="var(--c-ink)" />
            </g>
          </g>
        ) : null}
        {seat.sealed ? (
          <motion.g
            key={`seal-${seat.kind}-${seat.version}`}
            transform={`translate(${w / 2 - 13} ${h / 2 - 13})`}
          >
            <motion.g
              initial={reduced ? { opacity: 0 } : { scale: 1.5, rotate: -12, opacity: 0 }}
              animate={reduced ? { opacity: 1 } : { scale: 1, rotate: -6, opacity: 1 }}
              transition={reduced ? { duration: 0.15 } : { ...spring.snap, delay: d(180) }}
              style={{ transformBox: "fill-box", transformOrigin: "center" }}
            >
              <circle r={10} fill="var(--c-paper)" stroke={agentColor(seat.seat)} strokeWidth={1.5} />
              <GlyphShape seat={seat.seat} r={6} />
            </motion.g>
          </motion.g>
        ) : null}
        {marks.map((kind, index) => (
          <motion.g
            key={`${seat.version}-${index}`}
            transform={`translate(${w / 2 - 2} ${-h / 2 + 11 + index * 13})`}
          >
            <motion.g
              initial={reduced ? { opacity: 0 } : { scale: 1.4, opacity: 0 }}
              animate={reduced ? { opacity: 1 } : { scale: 1, opacity: 1 }}
              transition={reduced ? { duration: 0.15 } : { ...spring.snap, delay: d(BEAT.stamp * index) }}
              style={{ transformBox: "fill-box", transformOrigin: "center" }}
            >
              <DecisionSeal kind={kind} r={5.5} />
            </motion.g>
          </motion.g>
        ))}
      </motion.g>
    </motion.g>
  );
}

interface HandProps {
  ctx: Ctx;
  place: SeatPlace;
  seat: SeatState;
}

/** The deck dealt to one seat: one stack per seat, never one paper per pair. */
function Hand({ ctx, place, seat }: HandProps) {
  const { geo, reduced, full, d } = ctx;
  const { width: w, height: h } = geo.paper;
  const at = place.paperAt;
  const layers = Math.min(3, Math.max(1, seat.hand));
  const delay = d(BEAT.dealStagger * seat.seat);
  return (
    <motion.g
      className="hs-hand"
      data-seat={seat.seat}
      initial={reduced ? { x: at.x, y: at.y, opacity: 0 } : { x: geo.deck.x, y: geo.deck.y, opacity: 0, scale: 0.9 }}
      animate={{ x: at.x, y: at.y, opacity: 1, scale: 1 }}
      exit={{ opacity: 0, transition: { duration: reduced ? 0.15 : d(150) } }}
      transition={
        reduced
          ? { x: { duration: 0 }, y: { duration: 0 }, opacity: { duration: 0.15 } }
          : { duration: d(BEAT.deal), delay, ease: ease.out }
      }
      style={{ transformBox: "fill-box", transformOrigin: "center" }}
    >
      <g transform={`rotate(${place.tilt})`}>
        {Array.from({ length: layers }, (_, index) => layers - 1 - index).map((layer) => (
          <rect
            key={layer}
            x={-w / 2 + layer * 2}
            y={-h / 2 - layer * 2}
            width={w}
            height={h}
            rx={4}
            fill="var(--c-paper)"
            stroke={seat.handKind === "notes" ? "var(--c-ink-soft)" : "var(--c-line)"}
            strokeWidth={1.5}
            strokeDasharray={seat.handKind === "notes" ? "5 3" : undefined}
          />
        ))}
        {seat.status === "reading" && full ? (
          <motion.rect
            x={-w / 2 + 4}
            y={-h / 2}
            width={w - 8}
            height={2.5}
            rx={1}
            fill="var(--c-accent)"
            initial={{ y: -h / 2 }}
            animate={{ y: [-h / 2, h / 2 - 3, -h / 2], opacity: 0.6 }}
            transition={{ duration: 0.9, repeat: Infinity, ease: ease.inOut }}
          />
        ) : null}
      </g>
    </motion.g>
  );
}

function SeatAvatar({ ctx, place, seat }: { ctx: Ctx; place: SeatPlace; seat: SeatState }) {
  const { geo, reduced, d } = ctx;
  const r = geo.seatRadius;
  const failed = seat.failed;
  const active = seat.status === "writing" || seat.status === "reading";
  const rise = reduced ? { opacity: 0 } : { opacity: 0, y: place.seatAt.y + 16, scale: 0.9 };
  return (
    <motion.g
      className="hs-seat-avatar"
      data-seat={seat.seat}
      initial={{ x: place.seatAt.x, ...rise }}
      animate={{ x: place.seatAt.x, y: place.seatAt.y, scale: 1, opacity: failed ? 0.45 : 1 }}
      transition={
        reduced
          ? { duration: 0.15 }
          : { duration: d(BEAT.seat), delay: d(BEAT.seatStagger * seat.seat), ease: ease.out }
      }
      style={{ transformBox: "fill-box", transformOrigin: "center" }}
    >
      <motion.g
        key={failed ? "failed" : "ok"}
        initial={false}
        animate={failed && !reduced ? { x: [0, -4, 4, -3, 3, 0] } : { x: 0 }}
        transition={{ duration: d(180), ease: ease.inOut }}
      >
        <circle
          r={r}
          fill="var(--c-seat-bg)"
          stroke={agentColor(seat.seat)}
          strokeWidth={active ? 5 : 3}
          strokeDasharray={failed ? "6 4" : undefined}
        />
        <GlyphShape seat={seat.seat} r={r * 0.45} />
        {failed ? (
          <g transform={`translate(${r * 0.7} ${-r * 0.7})`}>
            <DecisionSeal kind="error" r={Math.max(7, r * 0.3)} />
          </g>
        ) : null}
      </motion.g>
    </motion.g>
  );
}

function Referee({ ctx, state, hasReferee }: { ctx: Ctx; state: StageState; hasReferee: boolean }) {
  const { geo, reduced, full, d } = ctx;
  const { at, width, height } = geo.referee;
  const writing = state.referee === "writing";
  return (
    <motion.g
      className="hs-referee"
      initial={{ x: at.x, y: at.y + 8, opacity: 0 }}
      animate={{ x: at.x, y: at.y, opacity: hasReferee ? 1 : 0.55 }}
      transition={{ duration: reduced ? 0.15 : d(BEAT.seat), ease: ease.out }}
    >
      <rect x={-width / 2} y={-height / 2} width={width} height={height} rx={10} fill="var(--c-table)" stroke="var(--c-accent)" strokeWidth={2.5} strokeDasharray={hasReferee ? undefined : "7 5"} />
      <g transform={`translate(${-width / 2 + height * 0.55} 0)`}>
        <RefereeMark r={Math.min(height * 0.28, 16)} />
      </g>
      <g transform={`translate(${width / 2 - height * 0.5} ${height * 0.1})`}>
        <motion.g
          key={`gavel-${state.gavel}`}
          initial={state.gavel > 0 && full ? { rotate: -35 } : false}
          animate={state.gavel > 0 && full ? { rotate: [-35, 0, 8, 0] } : { rotate: 0 }}
          transition={{ duration: 0.26, times: [0, 0.54, 0.77, 1] }}
          style={{ transformBox: "fill-box", transformOrigin: "bottom right" }}
        >
          <rect x={-18} y={-12} width={20} height={10} rx={3} fill="var(--c-accent)" />
          <rect x={-2} y={-9} width={12} height={4} rx={2} fill="var(--c-ink-soft)" />
        </motion.g>
      </g>
      {writing && full ? (
        <g transform={`translate(${-width * 0.05} ${height * 0.15})`}>
          <g className="hs-pen">
            <path d="M0 0 L9 -11 L12 -8 L3 3 Z" fill="var(--c-ink)" />
          </g>
        </g>
      ) : null}
    </motion.g>
  );
}

function Banner({ ctx, state, t }: { ctx: Ctx; state: StageState; t: Translate }) {
  const { reduced, speed } = ctx;
  const banner = state.banner;
  if (!banner) return null;
  const scale = speed === "instant" ? 0 : speed === "2x" ? 0.5 : 1;
  const inMs = reduced ? 150 : BEAT.banner.in * scale;
  const hold = speed === "instant" ? 600 : BEAT.banner.hold * (reduced ? 1 : scale);
  const out = reduced ? 150 : BEAT.banner.out * scale;
  const total = inMs + hold + out;
  return (
    <motion.div
      key={banner.id}
      className="hs-banner"
      aria-hidden="true"
      initial={{ opacity: 0, y: reduced ? 0 : -24 }}
      animate={{ opacity: [0, 1, 1, 0], y: 0 }}
      transition={{
        opacity: { duration: total / 1000, times: [0, inMs / total, (inMs + hold) / total, 1], ease: ease.out },
        y: { duration: inMs / 1000, ease: ease.out },
      }}
    >
      <strong>{t("hallRound", { round: banner.round, rounds: state.rounds })}</strong>
      {banner.round >= 2 ? <span>{t("hallRoundNext", { round: banner.round })}</span> : null}
    </motion.div>
  );
}

function SeatCard({
  seat,
  name,
  open,
  onToggle,
  locale,
  t,
}: {
  seat: SeatState;
  name: string;
  open: boolean;
  onToggle: () => void;
  locale: Locale;
  t: Translate;
}) {
  const id = `hs-card-${seat.seat}`;
  const tally = seat.tally;
  return (
    <li className="hs-card" data-active={seat.status === "writing" || seat.status === "reading"} data-failed={seat.failed}>
      <button type="button" className="hs-card-btn" aria-expanded={open} aria-controls={id} onClick={onToggle}>
        <GlyphIcon seat={seat.seat} size={22} />
        <span className="hs-card-main">
          <span className="hs-name" title={name}>
            {name}
          </span>
          <span className="hs-sub">
            {t("seat", { n: seat.seat + 1 })} · {seatStateText(seat, t)}
          </span>
        </span>
        {seat.score !== null ? (
          <span className="hs-median" aria-label={t("median", { n: numberFormat(locale).format(seat.score) })}>
            {numberFormat(locale).format(seat.score)}
          </span>
        ) : null}
      </button>
      {open ? (
        <div id={id} className="hs-card-body">
          {tally ? (
            <p className="meta">
              {t("hallDecisions", { accept: tally.accept, partial: tally.partial, reject: tally.reject })}
            </p>
          ) : null}
          {seat.text ? <Markdown>{seat.text}</Markdown> : <p className="meta">{t("hallCardEmpty")}</p>}
        </div>
      ) : null}
    </li>
  );
}

export function HallStage(props: HallStageProps): ReactElement {
  const { state, speed, reduced, locale, layout, seatNames, refereeName, refereePending } = props;
  const t: Translate = (key, vars) => translate(locale, key, vars);
  const geo = seatLayout(state.count, layout);
  const full = speed === "1x" && !reduced;
  const ctx: Ctx = { geo, speed, reduced, full, d: (ms) => seconds(ms, speed, reduced) };
  const [open, setOpen] = useState<number | null>(null);
  const hasReferee = refereeName !== null || state.referee !== "none";
  const announced = useAnnouncer(state.notes, (note) => noteText(note, seatNames, locale, t));
  const sway = useAnimationControls();
  const shuffles = state.deck.shuffles;
  useEffect(() => {
    if (shuffles > 0 && full) {
      void sway.start({
        x: [0, -24, 24, 0],
        rotate: [0, -3, 3, 0],
        transition: { duration: BEAT.shuffle / 1000, times: [0, 0.3, 0.7, 1], ease: ease.inOut },
      });
    }
  }, [shuffles, full, sway]);
  const winner = state.winnerSeat;
  const winnerPlace = winner === null ? undefined : geo.seats[winner];
  const board = state.seats
    .filter((seat) => seat.score !== null)
    .slice()
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || a.seat - b.seat);
  const phaseLabel =
    state.phase === "done"
      ? t("hallState_done")
      : state.phase === "failed"
        ? t("hallState_failed")
        : t(`phase_${state.phase}` as MessageKey);

  return (
    <section
      className="hs"
      data-layout={layout}
      data-speed={speed}
      data-reduced={reduced}
      data-phase={state.phase}
      aria-label={t("hallStage")}
    >
      <div className="hs-shell" data-bare={props.bare === true ? "true" : undefined}>
        <div className="hs-main">
          <div className="hs-stage" style={{ aspectRatio: `${geo.width} / ${geo.height}` }}>
            <svg
              className="hs-svg"
              viewBox={`0 0 ${geo.width} ${geo.height}`}
              preserveAspectRatio="xMidYMid meet"
              aria-hidden="true"
              focusable="false"
            >
              <ellipse cx={geo.center.x} cy={geo.center.y} rx={geo.table.rx + 90} ry={geo.table.ry + 70} fill="var(--c-line-soft)" opacity={0.18} />
              <ellipse cx={geo.center.x} cy={geo.center.y} rx={geo.table.rx} ry={geo.table.ry} fill="var(--c-table)" />
              <ellipse cx={geo.center.x} cy={geo.center.y} rx={geo.table.rx} ry={geo.table.ry} fill="none" stroke="var(--c-table-rim)" strokeWidth={8} />
              {state.gavel > 0 && full ? (
                <motion.ellipse
                  key={`pulse-${state.gavel}`}
                  cx={geo.center.x}
                  cy={geo.center.y}
                  rx={geo.table.rx}
                  ry={geo.table.ry}
                  fill="none"
                  stroke="var(--c-accent)"
                  strokeWidth={4}
                  style={{ transformBox: "fill-box", transformOrigin: "center" }}
                  initial={{ scale: 0.2, opacity: 0.5 }}
                  animate={{ scale: 1, opacity: 0 }}
                  transition={{ duration: 0.3, ease: ease.out }}
                />
              ) : null}
              {geo.seats.map((place) => (
                <rect
                  key={`place-${place.seat}`}
                  x={place.paperAt.x - geo.paper.width / 2 - 3}
                  y={place.paperAt.y - geo.paper.height / 2 - 3}
                  width={geo.paper.width + 6}
                  height={geo.paper.height + 6}
                  rx={6}
                  fill="none"
                  stroke="var(--c-line)"
                  strokeWidth={1.5}
                  strokeDasharray="6 5"
                  opacity={0.5}
                  transform={`rotate(${place.tilt} ${place.paperAt.x} ${place.paperAt.y})`}
                />
              ))}
              <Referee ctx={ctx} state={state} hasReferee={hasReferee} />
              {geo.seats.map((place) => (
                <SeatAvatar key={`avatar-${place.seat}`} ctx={ctx} place={place} seat={state.seats[place.seat] as SeatState} />
              ))}
              <motion.g animate={sway} style={{ transformBox: "fill-box", transformOrigin: "center" }}>
                {geo.seats.map((place) => (
                  <Paper
                    key={`paper-${place.seat}`}
                    ctx={ctx}
                    place={place}
                    seat={state.seats[place.seat] as SeatState}
                    hidden={winner === place.seat}
                  />
                ))}
              </motion.g>
              <AnimatePresence>
                {geo.seats.map((place) => {
                  const seat = state.seats[place.seat] as SeatState;
                  return seat.hand > 0 && !seat.failed ? <Hand key={`hand-${place.seat}`} ctx={ctx} place={place} seat={seat} /> : null;
                })}
              </AnimatePresence>
            </svg>

            <div className="hs-overlay">
              <ol className="hs-seats" aria-label={t("hallMembers")}>
                {geo.seats.map((place) => {
                  const seat = state.seats[place.seat] as SeatState;
                  const name = seatName(seatNames, place.seat, t);
                  const stateText = seatStateText(seat, t);
                  const pos = overlayPosition(place.seatAt, geo);
                  const size = ((geo.seatRadius * 2) / geo.width) * 100;
                  return (
                    <li
                      key={place.seat}
                      className="hs-seat"
                      data-chip={place.chip}
                      data-align={place.chipAlign}
                      data-status={seat.failed ? "failed" : seat.status}
                      style={{ left: pos.left, top: pos.top, width: `${size}%` }}
                    >
                      <button
                        type="button"
                        className="hs-seat-btn"
                        aria-expanded={open === place.seat}
                        aria-controls={`hs-card-${place.seat}`}
                        aria-label={t("hallSeatLabel", {
                          n: place.seat + 1,
                          glyph: glyphChar(place.seat),
                          name,
                          state: stateText,
                        })}
                        onClick={() => setOpen(open === place.seat ? null : place.seat)}
                      >
                        <span className="hs-sr">{glyphChar(place.seat)}</span>
                      </button>
                      {place.chip !== "none" ? (
                        <span className="hs-chip" aria-hidden="true">
                          <span className="hs-chip-name" title={name}>
                            <GlyphIcon seat={place.seat} /> {name}
                          </span>
                          <span className="hs-chip-state">{stateText}</span>
                        </span>
                      ) : null}
                      {seat.score !== null ? (
                        <motion.span
                          key={`score-${seat.score}`}
                          className="hs-score"
                          aria-hidden="true"
                          initial={reduced ? { opacity: 0 } : { scale: 0.6, opacity: 0 }}
                          animate={{ scale: 1, opacity: 1 }}
                          transition={reduced ? { duration: 0.15 } : { ...spring.snap, delay: ctx.d(80 * place.seat) }}
                        >
                          <ScoreValue value={seat.score} locale={locale} play={full} delay={ctx.d(80 * place.seat)} />
                        </motion.span>
                      ) : null}
                    </li>
                  );
                })}
              </ol>

              <AnimatePresence>
                {geo.seats.map((place) => {
                  const seat = state.seats[place.seat] as SeatState;
                  if (seat.hand <= 0 || seat.failed) return null;
                  const pos = overlayPosition(place.paperAt, geo);
                  return (
                    <motion.span
                      key={`flow-${place.seat}`}
                      className="hs-flow"
                      aria-hidden="true"
                      style={{ left: pos.left, top: pos.top }}
                      initial={reduced ? { opacity: 0 } : { scale: 0.6, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      exit={{ opacity: 0 }}
                      transition={reduced ? { duration: 0.15 } : { ...spring.snap, delay: ctx.d(BEAT.deal + BEAT.dealStagger * place.seat) }}
                    >
                      ×{seat.hand}
                    </motion.span>
                  );
                })}
              </AnimatePresence>

              {state.deck.labels && state.deck.count > 0 ? (
                <div
                  className="hs-deck-labels"
                  aria-hidden="true"
                  style={{ left: overlayPosition(geo.deck, geo).left, top: overlayPosition({ x: geo.deck.x, y: geo.deck.y - geo.paper.height / 2 - 14 }, geo).top }}
                >
                  {state.deck.labels.map((label, index) => (
                    <motion.span
                      key={`${state.deck.shuffles}-${label}`}
                      initial={reduced ? { opacity: 0 } : { opacity: 0, y: index % 2 === 0 ? -6 : 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: reduced ? 0.15 : ctx.d(BEAT.shuffle / 2), delay: reduced ? 0 : ctx.d(40 * index) }}
                    >
                      {label}
                    </motion.span>
                  ))}
                  <span className="hs-deck-note">{t("hallShuffled")}</span>
                </div>
              ) : null}

              <div
                className="hs-referee-chip"
                data-state={state.referee}
                data-present={hasReferee}
                style={overlayPosition(geo.referee.chipAt, geo)}
              >
                <span className="hs-chip-name" title={refereeName ?? undefined}>
                  {refereeName !== null
                    ? t("hallRefereeChip", { model: refereeName })
                    : hasReferee
                      ? t("hallReferee")
                      : refereePending
                        ? t("hallRefereeUnset")
                        : t("hallNoReferee")}
                </span>
                {state.referee === "writing" ? <span className="hs-chip-state">{t("hallRefereeWriting")}</span> : null}
              </div>

              <Banner ctx={ctx} state={state} t={t} />

              {winnerPlace ? (
                <motion.div
                  layoutId="winner-paper"
                  className="hs-twin"
                  aria-hidden="true"
                  style={{
                    left: `${((winnerPlace.paperAt.x - geo.paper.width / 2) / geo.width) * 100}%`,
                    top: `${((winnerPlace.paperAt.y - geo.paper.height / 2) / geo.height) * 100}%`,
                    width: `${(geo.paper.width / geo.width) * 100}%`,
                    aspectRatio: `${geo.paper.width} / ${geo.paper.height}`,
                    rotate: winnerPlace.tilt,
                    borderColor: agentColor(winnerPlace.seat),
                  }}
                />
              ) : null}
            </div>
          </div>

          <div className="hs-sr" role="status" aria-live="polite">
            {announced}
          </div>

          <ul className="hs-cards">
            {state.seats.map((seat) => (
              <SeatCard
                key={seat.seat}
                seat={seat}
                name={seatName(seatNames, seat.seat, t)}
                open={open === seat.seat}
                onToggle={() => setOpen(open === seat.seat ? null : seat.seat)}
                locale={locale}
                t={t}
              />
            ))}
          </ul>
        </div>

        {props.bare ? null : (
        <aside className="hs-side" aria-label={t("hallSide")}>
          <p className="hs-phase">
            <strong>{t("hallRound", { round: state.round, rounds: state.rounds })}</strong>
            <span>{phaseLabel}</span>
          </p>
          {props.calls !== undefined ? <p className="meta">{t("hallCalls", { n: props.calls })}</p> : null}
          {props.demo ? <p className="badge">{t("demoBadge")}</p> : null}
          {board.length > 0 ? (
            <>
              <h3>{t("hallBoard")}</h3>
              <ol className="hs-board">
                {board.map((seat) => (
                  <motion.li key={seat.seat} layout transition={spring.layout}>
                    <GlyphIcon seat={seat.seat} />
                    <span className="hs-name" title={seatName(seatNames, seat.seat, t)}>
                      {seatName(seatNames, seat.seat, t)}
                    </span>
                    <span className="hs-median">{numberFormat(locale).format(seat.score ?? 0)}</span>
                  </motion.li>
                ))}
              </ol>
            </>
          ) : null}
          {props.onSkip && state.status === "running" ? (
            <button type="button" onClick={props.onSkip}>
              {t("hallSkip")}
            </button>
          ) : null}
        </aside>
        )}
      </div>
    </section>
  );
}
