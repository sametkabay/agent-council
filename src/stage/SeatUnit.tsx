import type { ReactElement, ReactNode } from "react";
import { GlyphIcon } from "@/hall/glyphs";
import { IdeaCard, type IdeaCardProps } from "./IdeaCard";
import { shortenModelName } from "./modelName";

/** A model name in a seat header keeps at most this many characters; the full name sits in `title`. */
export const SEAT_HEADER_MODEL_MAX = 22;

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
}

function Avatar({ seat, ring, failed }: { seat: number; ring: boolean; failed: boolean }): ReactElement {
  return (
    <span className="seat-unit__avatar" data-ring={ring ? "true" : undefined} data-failed={failed ? "true" : undefined}>
      <span className="seat-unit__ring" />
      <GlyphIcon seat={seat} size={18} />
      {failed ? (
        <span className="seat-unit__alert" aria-hidden="true">
          !
        </span>
      ) : null}
    </span>
  );
}

/**
 * Avatar and card as one piece (ui-ux-v3 §3.1). The avatar sits on the card's top-left corner, half
 * inside it, so it is always plain whose card it is (B12, B13). On a phone (§5.3) the header is a row
 * above a full-width card. Name, model and status chip make the header; the status chip is the only
 * place this seat's state is said.
 */
export function SeatUnit({ seat, name, model, status, ring = false, layout, dockRef, unitTestId, ...card }: SeatUnitProps): ReactElement {
  const head = (
    <div className="seat-unit__head">
      <Avatar seat={seat} ring={ring} failed={card.failed ?? false} />
      <span className="seat-unit__who">
        <span className="seat-unit__name">{name}</span>
        {model ? (
          <span className="seat-unit__model" title={model}>
            {shortenModelName(model, SEAT_HEADER_MODEL_MAX)}
          </span>
        ) : null}
      </span>
      <span className="seat-unit__status">{status}</span>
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
