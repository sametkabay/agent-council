import { overlayPosition, type HallLayoutResult, type Point, type SeatPlace } from "./geometry";

/**
 * Where the idea cards sit on the wide stage, in canvas units (the 960 × 660 canvas of
 * `geometry.ts`). A card rests between its seat and the middle of the table, on the line from the
 * seat to the centre. The distances are tuned per seat count so no card touches another, an avatar
 * or the referee's lectern, at the card sizes below; `stageLayout.test.ts` checks that.
 */
const CARD_DISTANCE: Record<number, number> = { 2: 150, 3: 150, 4: 165, 5: 140, 6: 120 };

/** Card size in canvas units. Five and six seats get small cards. */
export function cardSize(count: number): { width: number; height: number } {
  return count <= 4 ? { width: 187, height: 112 } : { width: 150, height: 90 };
}

export function cardPoint(place: SeatPlace, geo: HallLayoutResult, count: number): Point {
  const distance = CARD_DISTANCE[count] ?? 140;
  const dx = geo.center.x - place.seatAt.x;
  const dy = geo.center.y - place.seatAt.y;
  const length = Math.hypot(dx, dy) || 1;
  return { x: place.seatAt.x + (dx / length) * distance, y: place.seatAt.y + (dy / length) * distance };
}

/**
 * The card's centre as an offset from its seat's avatar, in the container-width units (`cqw`) the
 * CSS multiplies back: the stage is the query container, and `1cqw` is 1% of its width, so a
 * canvas distance `d` is `d / width * 100` of them (heights too, the canvas being scaled evenly).
 */
export function cardOffset(place: SeatPlace, geo: HallLayoutResult, count: number): { dx: number; dy: number } {
  const at = cardPoint(place, geo, count);
  return {
    dx: Number((((at.x - place.seatAt.x) / geo.width) * 100).toFixed(3)),
    dy: Number((((at.y - place.seatAt.y) / geo.width) * 100).toFixed(3)),
  };
}

/** Where a seat's avatar sits, as percentages of the stage, for the CSS `left` / `top`. */
export function seatPosition(place: SeatPlace, geo: HallLayoutResult): { left: string; top: string } {
  return overlayPosition(place.seatAt, geo);
}

/** The text of an answer without the Markdown marks, for a card of a few lines. */
export function plainText(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}(?:#{1,6}|>|[-*+]|\d+\.)\s+/gm, "")
    .replace(/[*_`~]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
