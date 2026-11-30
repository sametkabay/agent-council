import { Crown } from "lucide-react";
import type { ReactElement, ReactNode } from "react";
import { GlyphIcon } from "@/hall/glyphs";
import { IdeaCard, type IdeaCardProps } from "./IdeaCard";
import { shortenModelName } from "./modelName";

/**
 * A model name in a seat header keeps at most this many characters; the full name sits in `title`.
 * On a phone the header is a full-width row of its own: about 16 characters fit beside the name and chip.
 */
export const SEAT_HEADER_MODEL_MAX = 16;
/**
 * On the ring the name and the model sit one above the other beside the status chip ("Done · 12.9 s",
 * stage.css), so the model has the width of that column, not of a shared row (AGE-198 moved it there).
 * The same length as the stack header: the model is cut by the width it has, and a longer id is cut in
 * the middle (AGE-202 measured it: `e2e/seat-model-width.spec.ts`).
 */
export const SEAT_RING_MODEL_MAX = 16;
/** The ring keeps less of the start and more of the end: "qwen…-next" keeps the version (AGE-196). */
const RING_HEAD_SHARE = 0.4;

export type SeatUnitLayout = "ring" | "stack";

export interface SeatUnitProps extends Omit<IdeaCardProps, "head"> {
  /** "Amber", "Kehribar", or the seat's display name in a session. */
  name: string;
  /** The model id, shortened in the middle (§2.2). The demo has none. */
  model?: string;
  /** The status chip (`StatusChip`): the only place this seat's state is said. */
  status?: ReactNode;
  /** The avatar's ring turns: the seat is thinking or reading (static under reduced motion). */
  ring?: boolean;
  /** "ring": avatar on the card's corner, header inside the card. "stack" (phone): header row above a full-width card. */
  layout: SeatUnitLayout;
  /** The paper token lands here when another seat hands this one its answer. */
  dockRef?: (element: HTMLElement | null) => void;
  /** Test id of the whole unit (the card keeps `testId`). */
  unitTestId?: string;
  /** A live seat: the avatar is its button. Pressing it opens the seat in the inspector (`onOpen`) and `openTitle` is its tooltip. */
  onOpen?: () => void;
  openTitle?: string;
  /** The accessible name of the avatar: "Seat 2, ▲ Birch, Thinking". Without it the avatar is decoration. */
  avatarLabel?: string;
  /** A number in place of the glyph: an empty seat in the composer preview (§3.1). */
  avatarText?: string;
  /** The winner's crown on the avatar. */
  crown?: boolean;
}

interface AvatarProps {
  seat: number;
  ring: boolean;
  failed: boolean;
  label?: string | undefined;
  text?: string | undefined;
  crown: boolean;
  onOpen?: (() => void) | undefined;
  openTitle?: string | undefined;
}

function Avatar({ seat, ring, failed, label, text, crown, onOpen, openTitle }: AvatarProps): ReactElement {
  const inner = (
    <>
      <span className="seat-unit__ring" />
      {text === undefined ? <GlyphIcon seat={seat} size={18} /> : <span className="seat-unit__number">{text}</span>}
      {failed ? (
        <span className="seat-unit__alert" aria-hidden="true">
          !
        </span>
      ) : null}
      {crown ? <Crown className="seat-unit__crown" size={16} strokeWidth={2} aria-hidden="true" /> : null}
    </>
  );
  const common = { className: "seat-unit__avatar", "data-ring": ring ? "true" : undefined, "data-failed": failed ? "true" : undefined };
  if (onOpen) {
    return (
      <button type="button" {...common} aria-label={label} title={openTitle} onClick={onOpen}>
        {inner}
      </button>
    );
  }
  return label === undefined ? (
    <span {...common}>{inner}</span>
  ) : (
    <span {...common} role="img" aria-label={label}>
      {inner}
    </span>
  );
}

/**
 * Avatar and card as one piece (ui-ux-v3 §3.1). The avatar sits on the card's top-left corner, half
 * inside it, so it is always plain whose card it is (B12, B13). On a phone (§5.3) the header is a row
 * above a full-width card. Name, model and status chip make the header; the status chip is the only
 * place this seat's state is said.
 */
export function SeatUnit({ seat, name, model, status, ring = false, layout, dockRef, unitTestId, onOpen, openTitle, avatarLabel, avatarText, crown = false, ...card }: SeatUnitProps): ReactElement {
  // With an accessible name on the avatar, it already says the seat, its model and its state: the header repeats it for the eye only.
  const named = avatarLabel !== undefined;
  const head = (
    <div className="seat-unit__head">
      <Avatar seat={seat} ring={ring} failed={card.failed ?? false} label={avatarLabel} text={avatarText} crown={crown} onOpen={onOpen} openTitle={openTitle} />
      <span className="seat-unit__who" aria-hidden={named || undefined}>
        <span className="seat-unit__name">{name}</span>
        {model ? (
          <span className="seat-unit__model" title={model}>
            {layout === "ring" ? shortenModelName(model, SEAT_RING_MODEL_MAX, RING_HEAD_SHARE) : shortenModelName(model, SEAT_HEADER_MODEL_MAX)}
          </span>
        ) : null}
      </span>
      <span className="seat-unit__status" aria-hidden={named || undefined}>
        {status}
      </span>
      <span className="seat-unit__dock" ref={dockRef} aria-hidden="true" />
    </div>
  );
  return (
    <div className={`seat-unit seat-tone seat-tone--${seat % 6}`} data-layout={layout} data-testid={unitTestId}>
      {layout === "stack" ? head : null}
      <IdeaCard seat={seat} head={layout === "ring" ? head : undefined} {...card} />
    </div>
  );
}
