import { ArrowDown } from "lucide-react";
import type { ReactElement, ReactNode } from "react";
import { useFollowTail } from "./useFollowTail";

/**
 * A scrolling box that stays on its last line while `follow` is on (ui-ux-v3 §2.5 "Akan metin", §4.4).
 * If the reader scrolls up, following stops and a "Jump to end" pill appears; when the text is done the
 * box goes back to its first line. It is the one place the reader's answer and thought, and the
 * inspector's live reply and thought, get this behaviour. The box is focusable so a keyboard reaches
 * lines hidden below its edge.
 */
export function FollowBox({
  follow,
  jumpLabel,
  label,
  className,
  children,
}: {
  follow: boolean;
  jumpLabel: string;
  /** The accessible name of the region. */
  label: string;
  className?: string;
  children: ReactNode;
}): ReactElement {
  const tail = useFollowTail(follow);
  return (
    <div className={className ? `follow-box ${className}` : "follow-box"} data-follow={follow ? "true" : undefined}>
      <div ref={tail.ref} className="follow-box__scroll" role="region" aria-label={label} tabIndex={0} onScroll={tail.onScroll}>
        {children}
      </div>
      {tail.detached ? (
        <button type="button" className="idea-card__jump follow-box__jump" onClick={tail.jump}>
          <ArrowDown size={14} strokeWidth={2} aria-hidden="true" />
          {jumpLabel}
        </button>
      ) : null}
    </div>
  );
}
