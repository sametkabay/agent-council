import { describe, expect, it } from "vitest";
import { AMBIENT_SCENARIOS } from "./script";
import { ambientRound, ambientSeatStatus, cardLayers } from "./stageView";
import { ambientFrame, BEAT, scenarioDuration, type AmbientSegment } from "./timeline";

const first = AMBIENT_SCENARIOS[0]!;
const seg = (kind: AmbientSegment["kind"], text: string, hidden = "", alpha = 1): AmbientSegment => ({ kind, text, hidden, alpha });

describe("ambientSeatStatus", () => {
  it("thinks first, then writes, then is done, in the words of the status vocabulary", () => {
    expect(ambientSeatStatus(ambientFrame(first, "en", 100, 4), 0).status).toBe("thinking");
    expect(ambientSeatStatus(ambientFrame(first, "en", BEAT.think + BEAT.cardIn + 500, 4), 0).status).toBe("writing");
    // The last seat starts later: it is still thinking while the first one types.
    expect(ambientSeatStatus(ambientFrame(first, "en", BEAT.think + 100, 4), 3).status).toBe("thinking");
  });

  it("names the seat whose paper a reader holds", () => {
    const frame = ambientFrame(first, "en", 12_000, 4);
    expect(frame.phase).toBe("reading");
    expect(ambientSeatStatus(frame, 1)).toEqual({ status: "reading", from: 0 });
    expect(ambientSeatStatus(frame, 0)).toEqual({ status: "reading", from: 3 });
  });

  it("is done at the end", () => {
    const end = ambientFrame(first, "en", scenarioDuration(first, "en", 4) - 1, 4);
    expect(end.seats.map((seat) => ambientSeatStatus(end, seat.seat).status)).toEqual(["done", "done", "done", "done"]);
  });
});

describe("ambientRound", () => {
  it("is round 1 until the revision is in, round 2 after", () => {
    expect(ambientRound(ambientFrame(first, "en", 12_000, 4))).toBe(1);
    expect(ambientRound(ambientFrame(first, "en", scenarioDuration(first, "en", 4) - 1, 4))).toBe(2);
  });
});

describe("cardLayers", () => {
  const revising = [seg("same", "Cut the menu to"), seg("del", "six"), seg("add", "ei", "ght"), seg("same", "items.")];

  it("draws plain text as one layer", () => {
    expect(cardLayers([seg("same", "Hello")], "wide", "writing")).toHaveLength(1);
  });

  it("on a phone cross-fades the idea into the revision as it is typed, and never shows struck words", () => {
    const layers = cardLayers(revising, "stack", "revising");
    expect(layers).toHaveLength(2);
    expect(layers[0]!.segments.map((s) => s.text).join(" ")).toBe("Cut the menu to six items.");
    expect(layers[1]!.segments.some((s) => s.kind === "del")).toBe(false);
    expect(layers[1]!.segments.map((s) => s.text).join(" ")).toBe("Cut the menu to eight items.");
    expect(layers[1]!.plainAdds).toBe(true);
    expect(layers[0]!.opacity + layers[1]!.opacity).toBeCloseTo(1);
  });

  it("on a phone shows the clean revision once it is typed", () => {
    const done = [seg("same", "Cut the menu to"), seg("add", "eight"), seg("same", "items.")];
    expect(cardLayers(done, "stack", "round2")).toEqual([{ segments: done, opacity: 1, plainAdds: true }]);
  });

  it("on a desktop fades the marked-up revision in over the idea instead of typing into the line", () => {
    const layers = cardLayers(revising, "wide", "revising");
    expect(layers).toHaveLength(2);
    expect(layers[0]!.segments.map((s) => s.text).join(" ")).toBe("Cut the menu to six items.");
    expect(layers[1]!.segments.map((s) => `${s.kind}:${s.text}`)).toEqual(["same:Cut the menu to", "del:six", "add:eight", "same:items."]);
    expect(layers[1]!.segments.every((s) => s.hidden === "")).toBe(true);
    expect(layers[1]!.opacity).toBeCloseTo(2 / 5);
    // Once typed, the marked-up text stands alone.
    const typed = [seg("same", "Cut the menu to"), seg("del", "six"), seg("add", "eight"), seg("same", "items.")];
    expect(cardLayers(typed, "wide", "revising")).toEqual([{ segments: typed, opacity: 1 }]);
  });

  it("on a desktop fades the struck words out on a layer of their own as round 2 begins", () => {
    const fading = [seg("same", "Cut the menu to"), seg("del", "six", "", 0.2), seg("add", "eight"), seg("same", "items.")];
    const layers = cardLayers(fading, "wide", "round2");
    expect(layers).toHaveLength(2);
    expect(layers[0]!.opacity).toBeCloseTo(0.5);
    expect(layers[1]!.segments.some((s) => s.kind === "del")).toBe(false);
  });
});
