import { ArrowDown } from "lucide-react";
import type { CSSProperties, MouseEvent, ReactElement, ReactNode } from "react";
import { useFollowTail } from "./useFollowTail";

export interface IdeaCardProps {
  /** Seat index: the card's top line, tint and active ring take the seat's colour. */
  seat: number;
  /** Rendered inside the card, above the kind row (desktop `SeatUnit` puts its header here). */
  head?: ReactNode;
  /** "Answer · Round 1", "Draft → Revised". */
  kind?: ReactNode;
  /** Small marks on the kind row's right: the notes this card received. */
  aside?: ReactNode;
  /** The body's fixed height in lines. It never changes with the content, so the card never grows. */
  lines: number;
  /** The text is still arriving: show the last line. */
  follow?: boolean;
  /** With a label, a "Jump to end" pill appears when the user scrolled away from a following body. */
  jumpLabel?: string;
  /** Let the user scroll the body. The demo's cards are pictures and do not scroll by hand. */
  scrollable?: boolean;
  /** The card is being written or is selected: the seat-coloured ring. */
  active?: boolean;
  /** 0 → 1: the soft glow when the cards agree. */
  halo?: number;
  failed?: boolean;
  /** An empty seat (composer preview): plain surface, no top line. */
  empty?: boolean;
  /** Bottom-right corner: the score badge in a live session (WP3). */
  foot?: ReactNode;
  /**
   * A failed seat's actions (ui-ux-v4 §4.1), in the foot's left slot where the read button sits. They replace
   * that button; a card that can be read still opens its reader on a click.
   */
  actions?: ReactNode;
  /**
   * Opens the card's text in the reader. The whole card is then a click target, and a "Read more" button
   * (the keyboard's way in) sits at the foot's left. A click on a button inside the card, or one that
   * ends a text selection, is not a click on the card.
   */
  onRead?: () => void;
  readLabel?: string;
  readName?: string;
  children?: ReactNode;
  testId?: string;
}

/**
 * The idea card (ui-ux-v3 §3.1): a fixed-height body that follows the last line while text streams
 * and starts from the top once it is done, with a soft mask at the top edge instead of a cut line.
 */
export function IdeaCard({
  seat,
  head,
  kind,
  aside,
  lines,
  follow = false,
  jumpLabel,
  scrollable = false,
  active = false,
  halo = 0,
  failed = false,
  empty = false,
  foot,
  actions,
  onRead,
  readLabel,
  readName,
  children,
  testId,
}: IdeaCardProps): ReactElement {
  const tail = useFollowTail(follow);
  const onCardClick = onRead
    ? (event: MouseEvent<HTMLDivElement>) => {
        if ((event.target as Element).closest("button, a, summary, input, textarea, select")) return;
        if (globalThis.getSelection?.()?.toString()) return;
        onRead();
      }
    : undefined;
  const style = { "--lines": lines, "--halo": halo } as CSSProperties;
  return (
    <div
      className={`idea-card seat-tone seat-tone--${seat % 6}`}
      data-testid={testId}
      data-active={active ? "true" : undefined}
      data-halo={halo > 0.01 ? "true" : undefined}
      data-failed={failed ? "true" : undefined}
      data-empty={empty ? "true" : undefined}
      data-readable={onRead ? "true" : undefined}
      style={style}
      onClick={onCardClick}
    >
      {head}
      {kind === undefined && aside === undefined ? null : (
        <div className="idea-card__kind-row">
          {kind === undefined ? <span /> : <span className="idea-card__kind">{kind}</span>}
          {aside === undefined ? null : <span className="idea-card__aside">{aside}</span>}
        </div>
      )}
      <div className="idea-card__body-wrap">
        <div
          ref={tail.ref}
          className="idea-card__body"
          data-scrollable={scrollable ? "true" : undefined}
          data-follow={follow ? "true" : undefined}
          // A body that scrolls is reachable by keyboard, or its hidden lines could not be read without a pointer.
          tabIndex={scrollable ? 0 : undefined}
          onScroll={tail.onScroll}
        >
          {children}
        </div>
        {jumpLabel && tail.detached ? (
          <button type="button" className="idea-card__jump" onClick={tail.jump}>
            <ArrowDown size={14} strokeWidth={2} aria-hidden="true" />
            {jumpLabel}
          </button>
        ) : null}
      </div>
      {foot === undefined && !onRead && actions === undefined ? null : (
        <div className="idea-card__foot">
          {actions !== undefined ? (
            actions
          ) : onRead ? (
            <button type="button" className="idea-card__read" aria-label={readName} onClick={onRead}>
              {readLabel}
              <span aria-hidden="true"> →</span>
            </button>
          ) : (
            <span />
          )}
          {foot === undefined ? null : foot}
        </div>
      )}
    </div>
  );
}
