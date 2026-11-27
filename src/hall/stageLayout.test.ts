import { describe, expect, it } from "vitest";
import { seatLayout } from "./geometry.ts";
import { cardOffset, cardPoint, cardSize, plainText } from "./stageLayout.ts";

type Box = { left: number; top: number; right: number; bottom: number };
const box = (x: number, y: number, width: number, height: number): Box => ({ left: x - width / 2, top: y - height / 2, right: x + width / 2, bottom: y + height / 2 });
const hit = (a: Box, b: Box, pad = 0) => a.left < b.right + pad && b.left < a.right + pad && a.top < b.bottom + pad && b.top < a.bottom + pad;

describe("where the idea cards sit on the wide stage", () => {
  for (const count of [2, 3, 4, 5, 6]) {
    it(`${count} seats: no card touches another card, an avatar, the lectern or the stage edge`, () => {
      const geo = seatLayout(count, "wide");
      const size = cardSize(count);
      const cards = geo.seats.map((place) => {
        const at = cardPoint(place, geo, count);
        return box(at.x, at.y, size.width, size.height);
      });
      for (const [index, card] of cards.entries()) {
        for (const other of cards.slice(index + 1)) expect(hit(card, other, 4)).toBe(false);
        for (const place of geo.seats) expect(hit(card, box(place.seatAt.x, place.seatAt.y, 64, 64), 4)).toBe(false);
        // Below the referee's pill, inside the canvas.
        expect(card.top).toBeGreaterThanOrEqual(150);
        expect(card.bottom).toBeLessThanOrEqual(geo.height - 10);
        expect(card.left).toBeGreaterThanOrEqual(10);
        expect(card.right).toBeLessThanOrEqual(geo.width - 10);
      }
    });
  }

  it("small cards for five and six seats, the large one up to four", () => {
    expect(cardSize(4).width).toBeGreaterThan(cardSize(5).width);
    expect(cardSize(2)).toEqual(cardSize(4));
    expect(cardSize(5)).toEqual(cardSize(6));
  });

  it("the offset is the card's centre from the avatar's, as a share of the stage width", () => {
    const geo = seatLayout(3, "wide");
    const place = geo.seats[0]!;
    const at = cardPoint(place, geo, 3);
    const offset = cardOffset(place, geo, 3);
    expect(offset.dx * (geo.width / 100)).toBeCloseTo(at.x - place.seatAt.x, 1);
    expect(offset.dy * (geo.width / 100)).toBeCloseTo(at.y - place.seatAt.y, 1);
  });
});

describe("plainText", () => {
  it("strips Markdown marks for a card of a few lines", () => {
    expect(plainText("# Title\n\n**Bold** and _italic_ with `code`.")).toBe("Title Bold and italic with code.");
    expect(plainText("- one\n- two\n1. three")).toBe("one two three");
    expect(plainText("[a link](https://example.com) and ![img](x.png)")).toBe("a link and");
    expect(plainText("before\n```js\nlet x = 1;\n```\nafter")).toBe("before after");
    expect(plainText("  ")).toBe("");
  });
});
