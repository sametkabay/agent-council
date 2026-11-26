/**
 * Seat geometry for the 2D hall. Pure: the scene, the overlay and the tests share these numbers.
 * Seat k sits at `θ = (k + 0.5)·360°/N` (clockwise from 12 o'clock, so 12 o'clock is never a seat).
 * The mobile arc keeps the seats on the lower half. The referee stands at 12 o'clock, off the table.
 */

export type HallLayout = "wide" | "arc";

export interface Point {
  x: number;
  y: number;
}

export interface SeatPlace {
  seat: number;
  /** Degrees, clockwise from 12 o'clock. */
  theta: number;
  /** Centre of the seat avatar. */
  seatAt: Point;
  /** Centre of the paper in front of the seat. */
  paperAt: Point;
  /** Paper tilt, degrees. Leans gently towards the seat. */
  tilt: number;
  /** Where the status chip sits relative to the avatar. The wide layout puts it on the outer side. */
  chip: "above" | "below" | "none";
  /**
   * Seats close to the referee push their chip outwards (its inner edge starts at the avatar's
   * centre), so a chip never runs into the lectern or the referee's name.
   */
  chipAlign: "center" | "outer-left" | "outer-right";
}

export interface HallLayoutResult {
  layout: HallLayout;
  width: number;
  height: number;
  center: Point;
  table: { rx: number; ry: number };
  seats: SeatPlace[];
  deck: Point;
  referee: { at: Point; width: number; height: number; chipAt: Point };
  seatRadius: number;
  paper: { width: number; height: number };
}

interface Spec {
  width: number;
  height: number;
  center: Point;
  table: { rx: number; ry: number };
  place: { rx: number; ry: number };
  seat: { rx: number; ry: number };
  seatRadius: number;
  paper: { width: number; height: number };
  referee: { at: Point; width: number; height: number; chipAt: Point };
}

const SPECS: Record<HallLayout, Spec> = {
  wide: {
    width: 960,
    height: 660,
    center: { x: 480, y: 350 },
    table: { rx: 240, ry: 150 },
    place: { rx: 190, ry: 100 },
    seat: { rx: 345, ry: 222 },
    seatRadius: 36,
    paper: { width: 64, height: 84 },
    referee: { at: { x: 480, y: 70 }, width: 140, height: 64, chipAt: { x: 480, y: 124 } },
  },
  arc: {
    width: 360,
    height: 300,
    center: { x: 180, y: 150 },
    table: { rx: 116, ry: 58 },
    place: { rx: 86, ry: 40 },
    seat: { rx: 150, ry: 100 },
    seatRadius: 22,
    paper: { width: 36, height: 48 },
    referee: { at: { x: 180, y: 34 }, width: 96, height: 40, chipAt: { x: 180, y: 70 } },
  },
};

const RAD = Math.PI / 180;

/** Chips of upper seats closer than this (canvas units) to 12 o'clock lean outwards. */
const NEAR_REFEREE = 220;

/** Fixed CSS sizes of the HTML chips (px). They do not scale with the stage. */
export const CHIP_PX = { width: 132, height: 42, gap: 4 } as const;
export const REFEREE_CHIP_PX = { width: 150, height: 26 } as const;

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * The box a seat's chip covers, in canvas units, for a stage that is `stagePx` wide.
 * The chip is fixed in px while the canvas scales, so the box grows as the stage shrinks.
 */
export function chipBox(place: SeatPlace, layout: HallLayoutResult, stagePx: number): Box | null {
  if (place.chip === "none") return null;
  const unit = layout.width / stagePx;
  const width = CHIP_PX.width * unit;
  const height = CHIP_PX.height * unit;
  const gap = CHIP_PX.gap * unit;
  const centerX = place.seatAt.x;
  const left =
    place.chipAlign === "outer-right" ? centerX : place.chipAlign === "outer-left" ? centerX - width : centerX - width / 2;
  const top =
    place.chip === "above"
      ? place.seatAt.y - layout.seatRadius - gap - height
      : place.seatAt.y + layout.seatRadius + gap;
  return { left, top, right: left + width, bottom: top + height };
}

/** The referee's name pill and the lectern, in canvas units. */
export function refereeBoxes(layout: HallLayoutResult, stagePx: number): { lectern: Box; chip: Box } {
  const unit = layout.width / stagePx;
  const { at, width, height, chipAt } = layout.referee;
  const chipWidth = REFEREE_CHIP_PX.width * unit;
  const chipHeight = REFEREE_CHIP_PX.height * unit;
  return {
    lectern: { left: at.x - width / 2, top: at.y - height / 2, right: at.x + width / 2, bottom: at.y + height / 2 },
    chip: {
      left: chipAt.x - chipWidth / 2,
      top: chipAt.y - chipHeight / 2,
      right: chipAt.x + chipWidth / 2,
      bottom: chipAt.y + chipHeight / 2,
    },
  };
}

export function overlaps(a: Box, b: Box): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

/** Rounds half up even when the float lands a hair under .5 (sin 30° is 0.49999999999999994). */
function snap(value: number): number {
  return Math.round(value + 1e-9);
}

function onEllipse(center: Point, rx: number, ry: number, theta: number): Point {
  return {
    x: snap(center.x + rx * Math.sin(theta * RAD)),
    y: snap(center.y - ry * Math.cos(theta * RAD)),
  };
}

export function seatTheta(index: number, count: number, layout: HallLayout): number {
  return layout === "wide"
    ? ((index + 0.5) * 360) / count
    : 90 + ((index + 0.5) * 180) / count;
}

export function seatLayout(count: number, layout: HallLayout): HallLayoutResult {
  const spec = SPECS[layout];
  const seats: SeatPlace[] = Array.from({ length: count }, (_, seat) => {
    const theta = seatTheta(seat, count, layout);
    const chip: SeatPlace["chip"] =
      layout === "arc" ? "none" : Math.cos(theta * RAD) > 0.01 ? "above" : "below";
    const seatAt = onEllipse(spec.center, spec.seat.rx, spec.seat.ry, theta);
    const nearReferee = chip === "above" && Math.abs(seatAt.x - spec.center.x) < NEAR_REFEREE;
    const chipAlign: SeatPlace["chipAlign"] = nearReferee
      ? seatAt.x >= spec.center.x
        ? "outer-right"
        : "outer-left"
      : "center";
    return {
      seat,
      theta,
      seatAt,
      paperAt: onEllipse(spec.center, spec.place.rx, spec.place.ry, theta),
      tilt: Math.round(0.25 * (theta - 180)),
      chip,
      chipAlign,
    };
  });
  return {
    layout,
    width: spec.width,
    height: spec.height,
    center: spec.center,
    table: spec.table,
    seats,
    deck: spec.center,
    referee: spec.referee,
    seatRadius: spec.seatRadius,
    paper: spec.paper,
  };
}

/** A viewBox point as a CSS percentage pair, for the HTML overlay. */
export function overlayPosition(point: Point, layout: HallLayoutResult): { left: string; top: string } {
  return {
    left: `${((point.x / layout.width) * 100).toFixed(3)}%`,
    top: `${((point.y / layout.height) * 100).toFixed(3)}%`,
  };
}

/** The width (px) at which the hall switches from the wide table to the half-arc. */
export const ARC_BELOW_PX = 640;

export function layoutForWidth(widthPx: number): HallLayout {
  return widthPx < ARC_BELOW_PX ? "arc" : "wide";
}
