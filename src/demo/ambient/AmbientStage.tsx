import { BookOpen, Brain, Check, EqualApproximately, GitCompare, Handshake, MessageSquare, PenLine, Play, Repeat2, X, type LucideIcon } from "lucide-react";
import { Fragment, useCallback, useLayoutEffect, useRef, useState, type CSSProperties, type ReactElement } from "react";
import type { Locale, MessageKey } from "@/i18n";
import { PaperToken } from "@/stage/PaperToken";
import { SeatUnit } from "@/stage/SeatUnit";
import { StatusChip } from "@/stage/StatusChip";
import { statusText } from "@/stage/status";
import { TableCenter } from "@/stage/TableCenter";
import { arcPoint, tokenOpacity, type Point } from "@/stage/tokenPath";
import type { AmbientLayout } from "./geometry";
import { AMBIENT_SEAT_NAMES, type AmbientPhase, type NoteKind } from "./script";
import { ambientRound, ambientSeatStatus, cardLayers, type CardLayer } from "./stageView";
import type { AmbientFrame, AmbientSeatFrame } from "./timeline";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

const NOTE_ICON = { agree: Check, partial: EqualApproximately, disagree: X } as const;

/** The table centre's icon per phase (ui-ux-v3 §3.2). */
const PHASE_ICON: Record<AmbientPhase, LucideIcon> = {
  thinking: Brain,
  writing: PenLine,
  reading: BookOpen,
  noting: MessageSquare,
  revising: GitCompare,
  round2: Repeat2,
  converging: Handshake,
};

/** Body lines of a demo card: six on a desktop, four on a phone (§2.3, §4.1). Fixed, so nothing grows. */
const LINES: Record<AmbientLayout, number> = { wide: 6, stack: 4 };

function NoteMark({ kind, pop }: { kind: NoteKind; pop: number }) {
  const Icon = NOTE_ICON[kind];
  return (
    <span className={`ambient__note ambient__note--${kind}`} style={{ opacity: pop, transform: `scale(${0.6 + 0.4 * pop})` }}>
      <Icon size={12} strokeWidth={2.25} />
    </span>
  );
}

function Layer({ layer, cursor }: { layer: CardLayer; cursor: boolean }): ReactElement {
  const { segments } = layer;
  const typing = segments.findIndex((segment) => segment.hidden !== "");
  const cursorAt = typing === -1 ? segments.length - 1 : typing;
  return (
    <p className="ambient__text" data-plain-adds={layer.plainAdds ? "true" : undefined} style={layer.opacity < 1 ? { opacity: layer.opacity } : undefined}>
      {segments.map((segment, index) => (
        <Fragment key={index}>
          {index > 0 ? " " : ""}
          <span className={`ambient__seg ambient__seg--${segment.kind}`} style={segment.kind === "del" ? { opacity: segment.alpha } : undefined}>
            {segment.text}
          </span>
          {/* The cursor sits where the typing has got to, not after the room held for what is still to come. */}
          {cursor && index === cursorAt ? <span className="ambient__cursor" /> : null}
          {/* Room for words still to come is held only at the end of the line, never in the middle of it. */}
          {segment.hidden !== "" && index === segments.length - 1 ? <span className="ambient__unseen">{segment.hidden}</span> : null}
        </Fragment>
      ))}
    </p>
  );
}

function Seat({
  seat,
  frame,
  layout,
  name,
  t,
  dockRef,
}: {
  seat: AmbientSeatFrame;
  frame: AmbientFrame;
  layout: AmbientLayout;
  name: string;
  t: T;
  dockRef: (element: HTMLElement | null) => void;
}): ReactElement {
  const { card } = seat;
  const status = ambientSeatStatus(frame, seat.seat);
  const revised = card.version === 2;
  const kindText = revised ? t(layout === "stack" ? "stage_kindRevisedShort" : "stage_kindRevised") : t("stage_kindAnswer", { n: 1 });
  const turn = frame.slide ? 1 : Math.max(0.05, Math.abs(Math.cos(Math.PI * card.flip)));
  // The card is the seat's own and always on the table; only its words fade with the scenario.
  const content = card.visible * frame.opacity;
  const layers = cardLayers(seat.segments, layout, frame.phase);
  const style = { "--mark": card.addMark, "--content": content, "--fade": frame.opacity } as CSSProperties;
  return (
    <div className="ambient__seat" style={style}>
      <SeatUnit
        seat={seat.seat}
        layout={layout === "stack" ? "stack" : "ring"}
        name={name}
        status={<StatusChip status={status.status} label={statusText(status.status, t)} from={status.from} />}
        ring={seat.ring}
        dockRef={dockRef}
        unitTestId={`ambient-seat-${seat.seat}`}
        testId={`ambient-card-${seat.seat}`}
        lines={LINES[layout]}
        follow={card.cursor}
        active={card.cursor}
        halo={card.halo}
        kind={
          <span className="ambient__kind" style={{ transform: `scaleY(${turn})` }}>
            {kindText}
          </span>
        }
        aside={
          <span className="ambient__notes" style={{ opacity: frame.opacity }}>
            {seat.notes.map((note, index) => (
              <NoteMark key={index} kind={note.kind} pop={note.pop} />
            ))}
          </span>
        }
      >
        {seat.text === "" ? (
          <span className="ambient__skeleton" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
        ) : null}
        <span className="ambient__layers">
          {layers.map((layer, index) => (
            <Layer key={index} layer={layer} cursor={card.cursor && layers.length === 1} />
          ))}
        </span>
      </SeatUnit>
    </div>
  );
}

/** Measures each seat's dock (where a token lands) in the scene box, again whenever the scene resizes. */
function useDocks(count: number, layout: AmbientLayout) {
  const scene = useRef<HTMLDivElement>(null);
  const docks = useRef<Array<HTMLElement | null>>([]);
  const [points, setPoints] = useState<Point[]>([]);

  const measure = useCallback(() => {
    const box = scene.current?.getBoundingClientRect();
    if (!box) return;
    const next = docks.current.slice(0, count).map((dock) => {
      const rect = dock?.getBoundingClientRect();
      return rect ? { x: rect.left + rect.width / 2 - box.left, y: rect.top + rect.height / 2 - box.top } : { x: 0, y: 0 };
    });
    setPoints((prev) => (prev.length === next.length && prev.every((p, i) => Math.abs(p.x - next[i]!.x) < 0.5 && Math.abs(p.y - next[i]!.y) < 0.5) ? prev : next));
  }, [count]);

  useLayoutEffect(() => {
    measure();
    const element = scene.current;
    if (!element || typeof ResizeObserver !== "function") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    // A card grows or shrinks without the scene changing size (text wraps, a name gets longer): its dock moves with it.
    for (const dock of docks.current.slice(0, count)) {
      const card = dock?.closest(".seat-unit");
      if (card) observer.observe(card);
    }
    return () => observer.disconnect();
  }, [measure, layout, count]);

  const dockRef = useCallback(
    (index: number) => (element: HTMLElement | null) => {
      docks.current[index] = element;
    },
    [],
  );
  return { scene, points, dockRef };
}

/**
 * The ambient scene (ui-ux-v3 §4.1): seats with their cards around the table, the phase at the
 * table's centre, the question above. A card stays with its owner; when it is read, a small paper
 * token with the owner's glyph flies to the reader (§2.5). It draws one `AmbientFrame` and owns no
 * time. Nothing here shows a score, a rank, a log or a counter. For a screen reader the whole scene
 * is one image with a label; no live region.
 */
export function AmbientStage({
  frame,
  layout,
  label,
  paused,
  locale = "en",
  t,
}: {
  frame: AmbientFrame;
  layout: AmbientLayout;
  label: string;
  paused: boolean;
  locale?: Locale;
  t: T;
}) {
  const count = frame.seats.length;
  const names = AMBIENT_SEAT_NAMES[locale];
  const { scene, points, dockRef } = useDocks(count, layout);
  const round = ambientRound(frame);
  const center = (
    <TableCenter
      layout={layout === "stack" ? "strip" : "table"}
      phase={paused ? t("stage_paused") : frame.caption}
      icon={paused ? Play : PHASE_ICON[frame.phase]}
      round={t("stage_round", { n: round, m: 2 })}
      testId="ambient-caption"
    />
  );
  return (
    <div
      className="ambient"
      role="img"
      aria-label={label}
      data-testid="ambient-stage"
      data-layout={layout}
      data-phase={frame.phase}
      data-slide={frame.slide ? "true" : undefined}
      data-paused={paused ? "true" : undefined}
    >
      <div className="ambient__inner" aria-hidden="true">
        <p className="ambient__question" data-testid="ambient-question" style={{ opacity: frame.opacity }}>
          {frame.question}
        </p>
        {layout === "stack" ? center : null}
        <div className="ambient__scene" ref={scene}>
          {layout === "stack" ? null : center}
          <div className="stage-ring" data-seats={count} data-layout={layout}>
            {frame.seats.map((seat) => (
              <Seat key={seat.seat} seat={seat} frame={frame} layout={layout} name={names[seat.seat] ?? ""} t={t} dockRef={dockRef(seat.seat)} />
            ))}
          </div>
          {/* Reduced motion: the paper does not fly; the reader's chip says whose card it reads. */}
          {frame.slide || points.length < count
            ? null
            : frame.seats.map((seat) => {
                const { from, to, flight } = seat.card;
                const opacity = tokenOpacity(seat.seat, from, to, flight) * frame.opacity;
                if (opacity <= 0.001) return null;
                const a = points[from]!;
                const b = points[to]!;
                return <PaperToken key={seat.seat} seat={seat.seat} at={from === to ? b : arcPoint(a, b, flight)} opacity={opacity} testId={`ambient-token-${seat.seat}`} />;
              })}
        </div>
      </div>
    </div>
  );
}
