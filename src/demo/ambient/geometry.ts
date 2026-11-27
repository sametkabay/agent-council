/**
 * Where things sit on the ambient stage, in percent of the scene box. The stage moves cards with
 * `transform`, never with `left` or `top`, so a flight is not a layout shift.
 */
export interface Point {
  x: number;
  y: number;
}

export type AmbientLayout = "wide" | "stack";

/** Where seat `index`'s avatar sits, of `seats` seats. */
export function avatarPoint(index: number, seats: number, layout: AmbientLayout): Point {
  if (layout === "stack") return { x: 10, y: rowY(index, seats) };
  if (seats === 3) return [{ x: 17, y: 28 }, { x: 83, y: 28 }, { x: 50, y: 88 }][index] as Point;
  return [{ x: 14, y: 26 }, { x: 86, y: 26 }, { x: 86, y: 70 }, { x: 14, y: 70 }][index % 4] as Point;
}

/** Where a card sits when it rests in slot `index`: next to the avatar, toward the table. */
export function cardPoint(index: number, seats: number, layout: AmbientLayout): Point {
  if (layout === "stack") return { x: 56, y: rowY(index, seats) };
  if (seats === 3) return [{ x: 33, y: 28 }, { x: 67, y: 28 }, { x: 50, y: 72 }][index] as Point;
  return [{ x: 32, y: 26 }, { x: 68, y: 26 }, { x: 68, y: 70 }, { x: 32, y: 70 }][index % 4] as Point;
}

function rowY(index: number, seats: number): number {
  const top = 17;
  const bottom = 83;
  return seats === 1 ? 50 : top + (index * (bottom - top)) / (seats - 1);
}

/** A card on its way from slot `from` to slot `to`: a straight line with a small arc to one side. */
export function flightPoint(from: number, to: number, progress: number, seats: number, layout: AmbientLayout): Point {
  const a = cardPoint(from, seats, layout);
  const b = cardPoint(to, seats, layout);
  const p = progress;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) return a;
  const bulge = Math.sin(Math.PI * p) * Math.min(6, length * 0.16);
  return { x: a.x + dx * p + (-dy / length) * bulge, y: a.y + dy * p + (dx / length) * bulge };
}
