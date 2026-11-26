import { describe, expect, it } from "vitest";
import {
  ARC_BELOW_PX,
  chipBox,
  layoutForWidth,
  overlayPosition,
  overlaps,
  refereeBoxes,
  seatLayout,
  seatTheta,
  type Box,
} from "./geometry.ts";

type Row = [seatX: number, seatY: number, paperX: number, paperY: number, tilt: number];

/** The seat tables of the M2 hall design note (§1.2 and §1.4). */
const WIDE: Record<number, Row[]> = {
  2: [[825, 350, 670, 350, -22], [135, 350, 290, 350, 23]],
  3: [[779, 239, 645, 300, -30], [480, 572, 480, 450, 0], [181, 239, 315, 300, 30]],
  4: [[724, 193, 614, 279, -34], [724, 507, 614, 421, -11], [236, 507, 346, 421, 11], [236, 193, 346, 279, 34]],
  5: [
    [683, 170, 592, 269, -36],
    [808, 419, 661, 381, -18],
    [480, 572, 480, 450, 0],
    [152, 419, 299, 381, 18],
    [277, 170, 368, 269, 36],
  ],
  6: [
    [653, 158, 575, 263, -37],
    [825, 350, 670, 350, -22],
    [653, 542, 575, 437, -7],
    [308, 542, 385, 437, 8],
    [135, 350, 290, 350, 23],
    [307, 158, 385, 263, 38],
  ],
};

const ARC: Record<number, Array<[number, number, number, number]>> = {
  2: [[286, 221, 241, 178], [74, 221, 119, 178]],
  3: [[310, 200, 254, 170], [180, 250, 180, 190], [50, 200, 106, 170]],
  4: [[319, 188, 259, 165], [237, 242, 213, 187], [123, 242, 147, 187], [41, 188, 101, 165]],
  5: [[323, 181, 262, 162], [268, 231, 231, 182], [180, 250, 180, 190], [92, 231, 129, 182], [37, 181, 98, 162]],
  6: [
    [325, 176, 263, 160],
    [286, 221, 241, 178],
    [219, 247, 202, 189],
    [141, 247, 158, 189],
    [74, 221, 119, 178],
    [35, 176, 97, 160],
  ],
};

describe("hall geometry", () => {
  for (const count of [2, 3, 4, 5, 6]) {
    it(`wide table, N=${count} matches the design table`, () => {
      const layout = seatLayout(count, "wide");
      const rows = layout.seats.map((place): Row => [
        place.seatAt.x,
        place.seatAt.y,
        place.paperAt.x,
        place.paperAt.y,
        place.tilt,
      ]);
      // The note's table was rounded by hand: a half pixel may land either way.
      expect(rows).toHaveLength(WIDE[count]!.length);
      for (const [index, row] of rows.entries()) {
        for (const [column, value] of row.entries()) {
          expect(Math.abs(value - (WIDE[count]![index] as Row)[column]!), `N=${count} seat ${index + 1} col ${column}`).toBeLessThanOrEqual(1);
        }
      }
      expect(layout.width).toBe(960);
      expect(layout.height).toBe(660);
      expect(layout.deck).toEqual({ x: 480, y: 350 });
    });

    it(`mobile arc, N=${count} matches the design table`, () => {
      const layout = seatLayout(count, "arc");
      const rows = layout.seats.map((place) => [place.seatAt.x, place.seatAt.y, place.paperAt.x, place.paperAt.y]);
      expect(rows).toHaveLength(ARC[count]!.length);
      for (const [index, row] of rows.entries()) {
        for (const [column, value] of row.entries()) {
          expect(Math.abs(value - ARC[count]![index]![column]!), `N=${count} seat ${index + 1} col ${column}`).toBeLessThanOrEqual(1);
        }
      }
      expect(layout.width).toBe(360);
      expect(layout.height).toBe(300);
    });
  }

  it("never seats anyone at 12 o'clock and keeps the referee off the table", () => {
    for (const count of [2, 3, 4, 5, 6]) {
      const layout = seatLayout(count, "wide");
      for (const place of layout.seats) {
        expect(place.theta % 360).not.toBe(0);
        expect(place.seatAt.y).toBeGreaterThan(layout.referee.at.y);
      }
      expect(layout.referee.at).toEqual({ x: 480, y: 70 });
      expect(layout.referee.chipAt).toEqual({ x: 480, y: 124 });
    }
  });

  it("puts every chip on the outer side and drops chips on mobile", () => {
    const wide = seatLayout(5, "wide").seats.map((place) => place.chip);
    expect(wide).toEqual(["above", "below", "below", "below", "above"]);
    expect(seatLayout(5, "arc").seats.every((place) => place.chip === "none")).toBe(true);
  });

  it("keeps mobile seats on the lower half, 44 px targets apart, inside the canvas", () => {
    for (const count of [2, 3, 4, 5, 6]) {
      const layout = seatLayout(count, "arc");
      for (const place of layout.seats) {
        expect(place.seatAt.y).toBeGreaterThanOrEqual(layout.center.y);
        expect(place.seatAt.x + layout.seatRadius).toBeLessThanOrEqual(layout.width);
        expect(place.seatAt.x - layout.seatRadius).toBeGreaterThanOrEqual(0);
      }
      const gaps = layout.seats.slice(1).map((place, index) =>
        Math.hypot(place.seatAt.x - (layout.seats[index] as { seatAt: { x: number } }).seatAt.x, place.seatAt.y - (layout.seats[index] as { seatAt: { y: number } }).seatAt.y),
      );
      for (const gap of gaps) expect(gap).toBeGreaterThanOrEqual(44);
    }
  });

  it("keeps wide paper places apart (N=6)", () => {
    const layout = seatLayout(6, "wide");
    for (const [index, place] of layout.seats.entries()) {
      const next = layout.seats[(index + 1) % 6]!;
      const gap = Math.hypot(place.paperAt.x - next.paperAt.x, place.paperAt.y - next.paperAt.y);
      expect(gap).toBeGreaterThan(layout.paper.width);
    }
  });

  it("switches to the arc below 640 px", () => {
    expect(layoutForWidth(ARC_BELOW_PX - 1)).toBe("arc");
    expect(layoutForWidth(ARC_BELOW_PX)).toBe("wide");
    expect(layoutForWidth(1440)).toBe("wide");
  });

  it("turns a canvas point into overlay percentages", () => {
    const layout = seatLayout(3, "wide");
    expect(overlayPosition({ x: 480, y: 330 }, layout)).toEqual({ left: "50.000%", top: "50.000%" });
    expect(seatTheta(0, 2, "arc")).toBe(135);
  });

  // Chips are fixed in px while the canvas scales: at a 640 px viewport the stage is ~592 px wide.
  for (const stagePx of [592, 700, 880]) {
    it(`chips never cover a seat, a paper place, the lectern or each other (stage ${stagePx}px)`, () => {
      for (const count of [2, 3, 4, 5, 6]) {
        const layout = seatLayout(count, "wide");
        const { lectern, chip: refereeChip } = refereeBoxes(layout, stagePx);
        const around = (x: number, y: number, r: number): Box => ({ left: x - r, top: y - r, right: x + r, bottom: y + r });
        // A tilted paper's bounding box, with its dashed frame (the frame is 3 units wide; a corner of a tilted
        // frame is not its bounding box, so 1 unit is kept).
        const paperBox = (place: (typeof layout.seats)[number]): Box => {
          const angle = (Math.abs(place.tilt) * Math.PI) / 180;
          const halfW = (layout.paper.width * Math.cos(angle) + layout.paper.height * Math.sin(angle)) / 2 + 1;
          const halfH = (layout.paper.width * Math.sin(angle) + layout.paper.height * Math.cos(angle)) / 2 + 1;
          return { left: place.paperAt.x - halfW, top: place.paperAt.y - halfH, right: place.paperAt.x + halfW, bottom: place.paperAt.y + halfH };
        };
        // The stage leaves 24 px of margin below it, so a chip may hang that far past the canvas.
        const hang = 24 * (layout.width / stagePx);
        const boxes = layout.seats.map((place) => chipBox(place, layout, stagePx)!);
        for (const [index, place] of layout.seats.entries()) {
          const box = boxes[index]!;
          const label = `N=${count} seat ${index + 1} @${stagePx}`;
          expect(box.left, label).toBeGreaterThanOrEqual(0);
          expect(box.right, label).toBeLessThanOrEqual(layout.width);
          expect(box.top, label).toBeGreaterThanOrEqual(0);
          expect(box.bottom, label).toBeLessThanOrEqual(layout.height + hang);
          expect(overlaps(box, lectern), `${label} lectern`).toBe(false);
          expect(overlaps(box, refereeChip), `${label} referee chip`).toBe(false);
          for (const other of layout.seats) {
            if (other.seat !== place.seat) {
              expect(overlaps(box, around(other.seatAt.x, other.seatAt.y, layout.seatRadius)), `${label} avatar ${other.seat + 1}`).toBe(false);
              expect(overlaps(box, boxes[other.seat]!), `${label} chip ${other.seat + 1}`).toBe(false);
            }
            expect(overlaps(box, paperBox(other)), `${label} paper ${other.seat + 1}`).toBe(false);
          }
          expect(overlaps(box, around(place.seatAt.x, place.seatAt.y, layout.seatRadius)), `${label} own avatar`).toBe(false);
        }
      }
    });
  }

  it("has no chips on the arc", () => {
    expect(chipBox(seatLayout(3, "arc").seats[0]!, seatLayout(3, "arc"), 360)).toBeNull();
  });

  it("leans the chips of the upper seats that flank the referee outwards", () => {
    const six = seatLayout(6, "wide").seats.map((place) => place.chipAlign);
    expect(six).toEqual(["outer-right", "center", "center", "center", "center", "outer-left"]);
    const five = seatLayout(5, "wide").seats.map((place) => place.chipAlign);
    expect(five).toEqual(["outer-right", "center", "center", "center", "outer-left"]);
    const four = seatLayout(4, "wide").seats.map((place) => place.chipAlign);
    expect(four.every((align) => align === "center")).toBe(true);
  });
});
