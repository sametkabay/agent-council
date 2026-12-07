import { describe, expect, it } from "vitest";
import { diffWords } from "@/inspector/wordDiff";
import { LOCALES, type Locale } from "@/i18n";
import { AMBIENT_CAPTIONS, AMBIENT_DENSITY, AMBIENT_SCENARIOS, AMBIENT_SEAT_NAMES, AMBIENT_TEXT, ambientCps } from "./script";
import { ambientFrame, ambientPosition, BEAT, scenarioDuration } from "./timeline";

const first = AMBIENT_SCENARIOS[0]!;

/** Start of each beat in a 4-seat scenario, read back from the frames rather than from `BEAT`. */
function phaseAt(t: number, locale: Locale = "en", seats = 4) {
  return ambientFrame(first, locale, t, seats).phase;
}

describe("the script", () => {
  it("has at least four scenarios of four seats, in every language", () => {
    expect(AMBIENT_SCENARIOS.length).toBeGreaterThanOrEqual(4);
    for (const scenario of AMBIENT_SCENARIOS) {
      expect(scenario.seats).toHaveLength(4);
      for (const locale of LOCALES) expect(scenario.question[locale].length).toBeGreaterThan(10);
    }
    for (const locale of LOCALES) expect(AMBIENT_SEAT_NAMES[locale]).toHaveLength(4);
  });

  it("writes ideas of about 90–150 characters (scaled for Chinese, Japanese and Korean) whose revision changes words, with 2 to 4 notes per seat", () => {
    for (const scenario of AMBIENT_SCENARIOS) {
      for (const seat of scenario.seats) {
        for (const locale of LOCALES) {
          const density = AMBIENT_DENSITY[locale] ?? 1;
          expect(seat.idea[locale].length, `${scenario.id} ${locale} idea`).toBeGreaterThanOrEqual(Math.floor(80 * density));
          expect(seat.idea[locale].length, `${scenario.id} ${locale} idea`).toBeLessThanOrEqual(Math.ceil(160 * density));
          const ops = diffWords(seat.idea[locale], seat.revision[locale]);
          expect(ops.some((op) => op.kind === "del")).toBe(true);
          expect(ops.some((op) => op.kind === "add")).toBe(true);
        }
        expect(seat.notes.length).toBeGreaterThanOrEqual(2);
        expect(seat.notes.length).toBeLessThanOrEqual(4);
      }
    }
  });

  it("has a caption for every phase in every language", () => {
    for (const locale of LOCALES) {
      for (const text of Object.values(AMBIENT_CAPTIONS[locale])) expect(text.trim().length).toBeGreaterThanOrEqual(2);
    }
  });
});

describe("the words of every language", () => {
  it("cover every scenario, seat and caption of English, with the same keys and no copy of English", () => {
    const english = AMBIENT_TEXT.en;
    for (const locale of LOCALES) {
      const text = AMBIENT_TEXT[locale];
      expect(Object.keys(text.captions), locale).toEqual(Object.keys(english.captions));
      expect(Object.keys(text.scenarios), locale).toEqual(Object.keys(english.scenarios));
      for (const [id, scenario] of Object.entries(english.scenarios)) {
        const own = text.scenarios[id]!;
        expect(own.seats, `${locale} ${id}`).toHaveLength(scenario.seats.length);
        if (locale === "en") continue;
        expect(own.question, `${locale} ${id}`).not.toBe(scenario.question);
        own.seats.forEach((seat, index) => {
          expect(seat.idea.trim(), `${locale} ${id} ${index}`).not.toBe("");
          expect(seat.idea, `${locale} ${id} ${index}`).not.toBe(scenario.seats[index]!.idea);
          expect(seat.revision, `${locale} ${id} ${index}`).not.toBe(scenario.seats[index]!.revision);
          expect(seat.revision, `${locale} ${id} ${index}`).not.toBe(seat.idea);
        });
      }
    }
  });

  it("types the denser scripts slower, so a scene is about as long in every language", () => {
    expect(ambientCps("en")).toBe(ambientCps("ru"));
    for (const locale of ["zh", "ja", "ko"] as const) expect(ambientCps(locale)).toBeLessThan(ambientCps("en"));
  });
});

describe("cycle length", () => {
  it("is 30–40 s for every scenario, language and seat count", () => {
    for (const scenario of AMBIENT_SCENARIOS) {
      for (const locale of LOCALES) {
        for (const seats of [3, 4]) {
          const ms = scenarioDuration(scenario, locale, seats);
          expect(ms, `${scenario.id} ${locale} ${seats} seats`).toBeGreaterThanOrEqual(30_000);
          expect(ms, `${scenario.id} ${locale} ${seats} seats`).toBeLessThanOrEqual(40_000);
        }
      }
    }
  });

  it("is one number for a given scenario, language and seat count", () => {
    expect(scenarioDuration(first, "en", 4)).toBe(scenarioDuration(first, "en", 4));
  });
});

describe("ambientFrame · phase boundaries", () => {
  it("starts thinking, with no cards, and the scenario fading in", () => {
    const frame = ambientFrame(first, "en", 0, 4);
    expect(frame.phase).toBe("thinking");
    expect(frame.caption).toBe("Thinking");
    expect(frame.opacity).toBe(0);
    expect(frame.seats.every((seat) => seat.card.visible === 0 && seat.text === "" && seat.ring)).toBe(true);
    expect(ambientFrame(first, "en", BEAT.fade, 4).opacity).toBe(1);
  });

  it("moves from thinking to writing exactly when the think beat ends", () => {
    expect(phaseAt(BEAT.think - 1)).toBe("thinking");
    expect(phaseAt(BEAT.think)).toBe("writing");
  });

  it("visits every phase, in order, once per pass", () => {
    const total = scenarioDuration(first, "en", 4);
    const seen: string[] = [];
    for (let t = 0; t < total; t += 50) {
      const phase = phaseAt(t);
      if (seen.at(-1) !== phase) seen.push(phase);
    }
    expect(seen).toEqual(["thinking", "writing", "reading", "noting", "revising", "round2", "reading", "noting", "converging"]);
  });

  it("shows no score, rank, log or counter: a frame has only phases, cards, notes and a caption", () => {
    const frame = ambientFrame(first, "en", 12_000, 4);
    expect(Object.keys(frame).sort()).toEqual(["caption", "opacity", "phase", "question", "seats", "slide"]);
    expect(Object.keys(frame.seats[0]!).sort()).toEqual(["card", "notes", "ring", "seat", "segments", "text"]);
  });
});

describe("ambientFrame · text flow", () => {
  it("types an idea at 32 characters a second, seat after seat", () => {
    const idea = first.seats[0]!.idea.en;
    const start = BEAT.think + BEAT.cardIn;
    expect(ambientFrame(first, "en", start, 4).seats[0]!.text).toBe("");
    const second = ambientFrame(first, "en", start + 1000, 4).seats[0]!.text;
    expect(second).toBe(idea.slice(0, 32));
    // The next seat starts 350 ms later.
    expect(ambientFrame(first, "en", start + 1000, 4).seats[1]!.text).toBe(idea.slice(0, 0) + first.seats[1]!.idea.en.slice(0, 20));
    // Later seats have no card until their turn.
    expect(ambientFrame(first, "en", BEAT.think + 10, 4).seats[3]!.card.visible).toBe(0);
  });

  it("only ever grows while writing, and ends on the full idea with the cursor gone", () => {
    let last = 0;
    for (let t = BEAT.think; t < BEAT.think + 6000; t += 100) {
      const length = ambientFrame(first, "en", t, 4).seats[0]!.text.length;
      expect(length).toBeGreaterThanOrEqual(last);
      last = length;
    }
    const done = ambientFrame(first, "en", BEAT.think + 6000, 4).seats[0]!;
    expect(done.text).toBe(first.seats[0]!.idea.en);
    expect(done.card.cursor).toBe(false);
  });

  it("blinks a cursor only while a card is being typed", () => {
    expect(ambientFrame(first, "en", BEAT.think + BEAT.cardIn + 500, 4).seats[0]!.card.cursor).toBe(true);
    expect(ambientFrame(first, "en", 100, 4).seats[0]!.card.cursor).toBe(false);
  });

  it("stamps the glyph seal after writing", () => {
    const frame = ambientFrame(first, "en", BEAT.think + 8000, 4);
    expect(frame.phase).not.toBe("thinking");
    expect(frame.seats.every((seat) => seat.card.seal === 1)).toBe(true);
  });
});

describe("ambientFrame · cards, notes and revisions", () => {
  const reading = 12_000;

  it("passes the cards one seat clockwise and has a neighbour read each", () => {
    const frame = ambientFrame(first, "en", reading, 4);
    expect(frame.phase).toBe("reading");
    expect(frame.seats.map((seat) => seat.card.to)).toEqual([1, 2, 3, 0]);
    expect(frame.seats.every((seat) => seat.card.scan !== null && seat.ring)).toBe(true);
  });

  it("flies a card with an eased progress that starts at 0 and ends at 1", () => {
    const line = (t: number) => ambientFrame(first, "en", t, 4).seats[0]!.card;
    let at = 0;
    while (ambientFrame(first, "en", at, 4).phase !== "reading") at += 10;
    expect(line(at).flight).toBeLessThan(0.001);
    expect(line(at + BEAT.share / 2).flight).toBeCloseTo(0.5, 1);
    expect(line(at + BEAT.share + 10).flight).toBe(1);
  });

  it("leaves notes on the cards and lets them pop in one after another", () => {
    let at = 0;
    while (ambientFrame(first, "en", at, 4).phase !== "noting") at += 10;
    expect(ambientFrame(first, "en", at + 1, 4).seats[0]!.notes.length).toBe(1);
    const later = ambientFrame(first, "en", at + BEAT.noteStagger + BEAT.note, 4).seats[0]!;
    expect(later.notes.map((note) => note.kind)).toEqual(first.seats[0]!.notes.slice(0, 2));
    expect(later.notes.every((note) => note.pop === 1)).toBe(true);
  });

  it("strikes the old words, types the new ones and turns the badge from v1 to v2", () => {
    const seat = first.seats[0]!;
    const ops = diffWords(seat.idea.en, seat.revision.en);
    let at = 0;
    while (ambientFrame(first, "en", at, 4).phase !== "revising") at += 10;

    const early = ambientFrame(first, "en", at + 1, 4).seats[0]!;
    expect(early.segments.some((segment) => segment.kind === "del" && segment.alpha > 0.9)).toBe(true);
    expect(early.segments.some((segment) => segment.kind === "add" && segment.text !== "")).toBe(false);
    // The room for the new words is already laid out, unseen.
    expect(early.segments.some((segment) => segment.kind === "add" && segment.hidden !== "")).toBe(true);
    expect(early.card.version).toBe(1);

    const struck = ambientFrame(first, "en", at + BEAT.struck, 4).seats[0]!;
    expect(struck.segments.find((segment) => segment.kind === "del")?.alpha).toBeCloseTo(0.4, 1);

    const typing = ambientFrame(first, "en", at + BEAT.struck + BEAT.reviseGap + 600, 4).seats[0]!;
    const added = typing.segments.filter((segment) => segment.kind === "add").map((segment) => segment.text).join(" ");
    const addable = ops.filter((op) => op.kind === "add").map((op) => op.text).join(" ");
    expect(added.length).toBeGreaterThan(0);
    expect(added.length).toBeLessThan(addable.length);
    // The card already reads v2 while its new words are being typed.
    expect(typing.card.version).toBe(2);
    expect(addable.startsWith(added.slice(0, 10))).toBe(true);

    const flipped = ambientFrame(first, "en", at + BEAT.struck + BEAT.reviseGap + 8000, 4).seats[0]!;
    expect(flipped.card.version).toBe(2);
    expect(flipped.card.flip).toBe(1);
  });

  it("drops the struck words when round 2 begins and keeps only the revision", () => {
    let at = 0;
    while (ambientFrame(first, "en", at, 4).phase !== "round2") at += 10;
    const settled = ambientFrame(first, "en", at + BEAT.pill - 10, 4);
    expect(settled.caption).toBe("Round 2 begins");
    for (const [index, seat] of settled.seats.entries()) {
      expect(seat.text).toBe(first.seats[index]!.revision.en.split(/\s+/).join(" "));
      expect(seat.segments.some((segment) => segment.kind === "del")).toBe(false);
      expect(seat.card.version).toBe(2);
    }
  });

  it("ends with every card home, glowing, and the scenario fading out", () => {
    const total = scenarioDuration(first, "en", 4);
    const end = ambientFrame(first, "en", total - 5, 4);
    expect(end.phase).toBe("converging");
    expect(end.seats.every((seat) => seat.card.halo === 1 && seat.card.from === seat.seat && seat.card.to === seat.seat)).toBe(true);
    expect(end.opacity).toBeLessThan(0.05);
  });
});

describe("ambientFrame · loop wrap", () => {
  it("wraps past the end: t and t + one pass look the same", () => {
    const total = scenarioDuration(first, "tr", 4);
    for (const t of [0, 3_333, 12_345, total - 100]) {
      expect(ambientFrame(first, "tr", t + total, 4)).toEqual(ambientFrame(first, "tr", t, 4));
    }
  });

  it("moves to the next scenario and wraps to the first after the last", () => {
    const durations = AMBIENT_SCENARIOS.map((scenario) => scenarioDuration(scenario, "en", 4));
    const round = durations.reduce((sum, ms) => sum + ms, 0);
    expect(ambientPosition(AMBIENT_SCENARIOS, "en", 0, 4, 0)).toEqual({ index: 0, local: 0, lap: 0 });
    expect(ambientPosition(AMBIENT_SCENARIOS, "en", durations[0]! + 5, 4, 0)).toMatchObject({ index: 1, local: 5 });
    expect(ambientPosition(AMBIENT_SCENARIOS, "en", round + 7, 4, 0)).toEqual({ index: 0, local: 7, lap: 1 });
    // A different start rotates the list; the pass takes the same time.
    expect(ambientPosition(AMBIENT_SCENARIOS, "en", 5, 4, 2)).toMatchObject({ index: 2, local: 5 });
    expect(ambientPosition(AMBIENT_SCENARIOS, "en", durations[2]! + 5, 4, 2)).toMatchObject({ index: 3 });
  });

  it("does not stall across three whole passes: the scene is always somewhere in a scenario", () => {
    const round = AMBIENT_SCENARIOS.reduce((sum, scenario) => sum + scenarioDuration(scenario, "en", 4), 0);
    const seen = new Set<number>();
    for (let t = 0; t < round * 3; t += 997) {
      const at = ambientPosition(AMBIENT_SCENARIOS, "en", t, 4, 1);
      seen.add(at.index);
      expect(at.local).toBeGreaterThanOrEqual(0);
      expect(at.local).toBeLessThan(scenarioDuration(AMBIENT_SCENARIOS[at.index]!, "en", 4));
    }
    expect(seen.size).toBe(AMBIENT_SCENARIOS.length);
  });
});

describe("ambientFrame · reduced layout", () => {
  const reduced = (t: number, locale: Locale = "en") => ambientFrame(first, locale, t, 4, true);

  it("is a slide show: every frame is a still slide with nothing flying, typing or turning", () => {
    const total = scenarioDuration(first, "en", 4, true);
    for (let t = 0; t < total; t += 400) {
      const frame = reduced(t);
      expect(frame.slide).toBe(true);
      for (const seat of frame.seats) {
        expect(seat.card.flight).toBe(0);
        expect(seat.card.from).toBe(seat.card.to);
        expect(seat.card.cursor).toBe(false);
        expect(seat.card.scan).toBeNull();
        expect(seat.ring).toBe(false);
      }
    }
  });

  it("holds each slide for 3.5 s and fades its words in over 140 ms at most (B30)", () => {
    expect(reduced(0).opacity).toBe(0);
    expect(BEAT.slideFade).toBeLessThanOrEqual(140);
    expect(reduced(BEAT.slideFade).opacity).toBe(1);
    expect(reduced(BEAT.slide - 1).opacity).toBe(1);
    expect(reduced(BEAT.slide).opacity).toBe(0);
    expect(reduced(0).phase).not.toBe(reduced(BEAT.slide).phase);
    expect(reduced(BEAT.slide + 1000).phase).toBe(reduced(BEAT.slide + 3000).phase);
  });

  it("shows struck and added words together, statically, on the revision slide", () => {
    let at = 0;
    while (reduced(at).phase !== "revising") at += BEAT.slide;
    const frame = reduced(at + 1000);
    const kinds = new Set(frame.seats[0]!.segments.map((segment) => segment.kind));
    expect(kinds.has("del") && kinds.has("add")).toBe(true);
    expect(frame.seats[0]!.card.version).toBe(2);
    // The same frame one second later: nothing changed.
    expect(reduced(at + 2000).seats[0]).toEqual(frame.seats[0]);
  });

  it("loops: the slide show repeats after its length, and the Turkish captions follow the locale", () => {
    const total = scenarioDuration(first, "en", 4, true);
    expect(total).toBe(7 * BEAT.slide);
    expect(reduced(total + 1234)).toEqual(reduced(1234));
    expect(reduced(0, "tr").caption).toBe("Düşünüyor");
    expect(reduced(0, "tr").question).toBe(first.question.tr);
  });
});

describe("ambientFrame · seats", () => {
  it("draws three seats on a phone, and the first three keep their words", () => {
    const four = ambientFrame(first, "en", 9_000, 4);
    const three = ambientFrame(first, "en", 9_000, 3);
    expect(three.seats).toHaveLength(3);
    expect(three.seats.map((seat) => seat.card.to)).toEqual(three.seats.map((seat) => (seat.seat + 1) % 3).slice(0, 3));
    expect(three.seats[0]!.text.length).toBeGreaterThan(0);
    expect(four.seats).toHaveLength(4);
  });
});
