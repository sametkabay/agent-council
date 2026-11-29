import { useLayoutEffect, useRef, useState, type RefObject } from "react";

/** A scroll offset within this many pixels of the end still counts as "at the end". */
const END_SLACK = 4;

/**
 * Keeps a body pinned to its last line while `follow` is on (ui-ux-v3 §2.5 "Akan metin"). If the
 * user scrolls up, following stops until they come back to the end or press "Jump to end". When
 * `follow` turns off (the text is done) the body goes back to its first line. The top edge fades
 * (`data-masked`) whenever a line is hidden above, so no line is ever cut in the middle (§1.2).
 * Scrolling never moves the layout: the body has a fixed height, so this is no layout shift.
 */
export function useFollowTail(follow: boolean): {
  ref: RefObject<HTMLDivElement | null>;
  detached: boolean;
  jump: () => void;
  onScroll: () => void;
} {
  const ref = useRef<HTMLDivElement | null>(null);
  const [detached, setDetached] = useState(false);
  const lastSet = useRef<number | null>(null);
  const wasFollowing = useRef(follow);

  // A detach from the last stream must not come back with the next one: when following stops, the next stream starts attached.
  const [prevFollow, setPrevFollow] = useState(follow);
  if (prevFollow !== follow) {
    setPrevFollow(follow);
    if (!follow) setDetached(false);
  }

  const mark = (el: HTMLDivElement) => {
    el.dataset.masked = el.scrollTop > 1 ? "true" : "false";
  };

  // Runs after every render: new text may have arrived.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (follow && !detached) {
      el.scrollTop = el.scrollHeight;
      lastSet.current = el.scrollTop;
    } else if (!follow && wasFollowing.current) {
      el.scrollTop = 0;
      lastSet.current = 0;
    }
    wasFollowing.current = follow;
    mark(el);
  });

  const onScroll = () => {
    const el = ref.current;
    if (!el) return;
    mark(el);
    if (!follow) return;
    // Our own writes fire scroll events too; only a move we did not make is the user's.
    if (lastSet.current !== null && Math.abs(el.scrollTop - lastSet.current) <= 1) return;
    const atEnd = el.scrollTop + el.clientHeight >= el.scrollHeight - END_SLACK;
    setDetached(!atEnd);
    lastSet.current = null;
  };

  const jump = () => {
    const el = ref.current;
    setDetached(false);
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    lastSet.current = el.scrollTop;
    mark(el);
  };

  return { ref, detached: follow && detached, jump, onScroll };
}
