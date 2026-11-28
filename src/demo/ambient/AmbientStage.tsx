import { Check, EqualApproximately, X } from "lucide-react";
import { Fragment, type CSSProperties } from "react";
import { agentColor } from "@/hall/glyphChars";
import { GlyphIcon } from "@/hall/glyphs";
import { avatarPoint, flightPoint, type AmbientLayout } from "./geometry";
import type { Locale } from "@/i18n";
import { AMBIENT_SEAT_NAMES, type NoteKind } from "./script";
import type { AmbientFrame, AmbientSeatFrame } from "./timeline";

const NOTE_ICON = { agree: Check, partial: EqualApproximately, disagree: X } as const;

function NoteMark({ kind, pop }: { kind: NoteKind; pop: number }) {
  const Icon = NOTE_ICON[kind];
  return (
    <span className={`ambient__note ambient__note--${kind}`} style={{ opacity: pop, transform: `scale(${0.6 + 0.4 * pop})` }}>
      <Icon size={13} strokeWidth={2.25} />
    </span>
  );
}

function Card({ seat, frame, layout, count }: { seat: AmbientSeatFrame; frame: AmbientFrame; layout: AmbientLayout; count: number }) {
  const { card } = seat;
  const { x, y } = flightPoint(card.from, card.to, card.flight, count, layout);
  // Until its own card is written, a seat shows three quiet dots in a faint card: it is thinking.
  const early = frame.phase === "thinking" || frame.phase === "writing";
  const shown = (early ? Math.max(0.6, card.visible) : card.visible) * frame.opacity;
  const style = {
    opacity: shown,
    "--seat": agentColor(seat.seat),
    "--mark": card.addMark,
    "--halo": card.halo,
    "--scan": card.scan === null ? 0 : card.scan,
  } as CSSProperties;
  const typing = seat.segments.findIndex((segment) => segment.hidden !== "");
  const cursorAt = typing === -1 ? seat.segments.length - 1 : typing;
  const turn = frame.slide ? 1 : Math.max(0.05, Math.abs(Math.cos(Math.PI * card.flip)));
  return (
    <div className="ambient__pos" style={{ transform: `translate(${x}%, ${y}%)` }}>
      <div
        className="ambient__card"
        data-testid={`ambient-card-${seat.seat}`}
        data-scan={card.scan === null ? undefined : "true"}
        data-halo={card.halo > 0.01 ? "true" : undefined}
        style={style}
      >
        <span className="ambient__seal" style={{ opacity: Math.min(1, card.seal * 3), transform: `scale(${1 + 0.4 * (1 - card.seal)})` }}>
          <GlyphIcon seat={seat.seat} size={16} />
        </span>
        <span className="ambient__badge" style={{ transform: `scaleY(${turn})` }}>
          v{card.version}
        </span>
        <p className="ambient__text">
          {seat.text === "" ? (
            <span className="ambient__dots">
              <i />
              <i />
              <i />
            </span>
          ) : null}
          {seat.segments.map((segment, index) => (
            <Fragment key={index}>
              {index > 0 ? " " : ""}
              <span
                className={`ambient__seg ambient__seg--${segment.kind}`}
                style={segment.kind === "del" ? { opacity: segment.alpha } : undefined}
              >
                {segment.text}
              </span>
              {/* The cursor sits where the typing has got to, not after the room held for what is still to come. */}
              {card.cursor && index === cursorAt ? <span className="ambient__cursor" /> : null}
              {/* Room for words still to come is held only at the end of the line, never in the middle of it:
                  an insertion flows in with its cursor, and the card's fixed height keeps the page still. */}
              {segment.hidden !== "" && index === seat.segments.length - 1 ? <span className="ambient__unseen">{segment.hidden}</span> : null}
            </Fragment>
          ))}
        </p>
        <span className="ambient__notes">
          {seat.notes.map((note, index) => (
            <NoteMark key={index} kind={note.kind} pop={note.pop} />
          ))}
        </span>
      </div>
    </div>
  );
}

function Avatar({ seat, layout, count, name }: { seat: AmbientSeatFrame; layout: AmbientLayout; count: number; name: string }) {
  const { x, y } = avatarPoint(seat.seat, count, layout);
  return (
    <div className="ambient__avatar-spot" style={{ left: `${x}%`, top: `${y}%` }}>
      <div className="ambient__avatar" data-testid={`ambient-seat-${seat.seat}`} data-ring={seat.ring ? "true" : undefined} style={{ "--seat": agentColor(seat.seat) } as CSSProperties}>
        <span className="ambient__ring" />
        <GlyphIcon seat={seat.seat} size={18} />
      </div>
      <span className="ambient__name">{name}</span>
    </div>
  );
}

/**
 * The ambient scene (ui-ux-v2 §2.3, §6): seats, their cards, the question and one line of caption.
 * It draws one `AmbientFrame` and owns no time. Nothing here shows a score, a rank, a log or a
 * counter. For a screen reader the whole scene is one image with a label; no live region.
 */
export function AmbientStage({
  frame,
  layout,
  label,
  paused,
  locale = "en",
}: {
  frame: AmbientFrame;
  layout: AmbientLayout;
  label: string;
  paused: boolean;
  locale?: Locale;
}) {
  const count = frame.seats.length;
  const names = AMBIENT_SEAT_NAMES[locale];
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
        <div className="ambient__scene">
          <div className="ambient__table" />
          {frame.seats.map((seat) => (
            <Avatar key={seat.seat} seat={seat} layout={layout} count={count} name={names[seat.seat] ?? ""} />
          ))}
          {frame.seats.map((seat) => (
            <Card key={seat.seat} seat={seat} frame={frame} layout={layout} count={count} />
          ))}
        </div>
        <p className="ambient__caption" data-testid="ambient-caption" key={frame.phase}>
          {frame.caption}
        </p>
      </div>
    </div>
  );
}
