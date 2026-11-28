/**
 * The paper token's path (ui-ux-v3 §2.5, K-0004): when a seat hands its answer to a reader, the card
 * stays where it is and a small token with the owner's glyph flies from the owner's card to the
 * reader's. Points are pixels in the scene box, measured from the cards themselves, so the path is
 * right in every layout: an arc across the table on a desktop, a vertical arc down a phone's list.
 */
export interface Point {
  x: number;
  y: number;
}

/** The token's largest sideways bulge, in pixels. A short hop bulges less (16 % of its length). */
export const MAX_BULGE = 40;

/** A point `progress` (0 → 1, already eased) along an arc from `a` to `b`, bulging to the left of the way. */
export function arcPoint(a: Point, b: Point, progress: number, maxBulge = MAX_BULGE): Point {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) return { x: a.x, y: a.y };
  const p = Math.min(1, Math.max(0, progress));
  const bulge = Math.sin(Math.PI * p) * Math.min(maxBulge, length * 0.16);
  return { x: a.x + dx * p + (-dy / length) * bulge, y: a.y + dy * p + (dx / length) * bulge };
}

/**
 * How visible a seat's token is. At home (from = to = owner) there is no token: the card is the
 * paper. It appears as it leaves, stays while it sits with the reader, and fades as it lands home.
 */
export function tokenOpacity(owner: number, from: number, to: number, flight: number): number {
  if (from === owner && to === owner) return 0;
  if (from === to) return 1;
  if (from === owner) return Math.min(1, flight / 0.15);
  if (to === owner) return Math.min(1, Math.max(0, (1 - flight) / 0.2));
  return 1;
}
