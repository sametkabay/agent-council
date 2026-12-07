import type { Locale } from "@/i18n";
import { diffWords, type DiffKind } from "@/inspector/wordDiff";
import { AMBIENT_CAPTIONS, ambientCps, type AmbientPhase, type AmbientScenario, type NoteKind } from "./script";

/**
 * The ambient demo as a pure function of time (ui-ux-v2 §6.2–6.3). `ambientFrame` takes a
 * scenario and a time and returns what the stage draws; it owns no timer, so a test can step it,
 * a pause freezes it, and nothing here can speed up under load.
 *
 * Beat lengths are the "slow" column of the §6.3 table. They are tuned together so one scenario
 * takes 30–40 s (checked by `timeline.test.ts`); change them through `BEAT`, not in the code below.
 */
export const BEAT = {
  /** The question and the cards fade in over this at the start and out over it at the end. */
  fade: 900,
  think: 2400,
  cardIn: 350,
  writeStagger: 350,
  seal: 1100,
  sealStamp: 700,
  share: 840,
  shareStagger: 120,
  read1: 3400,
  read2: 2400,
  note: 300,
  noteStagger: 160,
  notesHold: 800,
  struck: 600,
  reviseGap: 300,
  badge: 420,
  reviseHold: 1500,
  /** The "Round 2" caption. */
  pill: 1670,
  /** The words struck out in the revision are gone this long after the pill starts. */
  delGone: 400,
  converge: 3200,
  hold: 2600,
  /** The adds' underline fades over this once typing is done. */
  addMark: 800,
  /** Reduced layout: each slide stays this long. Its words fade in over `slideFade`; the cards never fade (B30). */
  slide: 3500,
  slideFade: 140,
} as const;

/** A struck-out word fades to this opacity during the revision. */
const STRUCK_ALPHA = 0.4;

export interface AmbientNote {
  kind: NoteKind;
  /** 0 → 1: the icon pops in. */
  pop: number;
}

export interface AmbientSegment {
  kind: DiffKind;
  /** What is on screen. */
  text: string;
  /** The tail still to be typed. The stage lays it out unseen, so the line breaks never move. */
  hidden: string;
  /** 0 → 1. A struck-out word fades; an added one is 1. */
  alpha: number;
}

export interface AmbientCard {
  /** 0 → 1. Zero: no card yet. */
  visible: number;
  /** The slot the card leaves, and the one it goes to. The same slot when it sits still. */
  from: number;
  to: number;
  /** 0 → 1, eased: how far along the flight from `from` to `to` the card is. */
  flight: number;
  /** 0 → 1: the glyph stamp in the card's corner. Zero before it, 1 after. */
  seal: number;
  version: 1 | 2;
  /** 0 → 1: the `v1 → v2` badge turning over. */
  flip: number;
  /** 0 → 1 over a 1600 ms loop while a neighbour reads the card, `null` otherwise. */
  scan: number | null;
  /** 0 → 1 → 0: the soft glow when the cards agree. */
  halo: number;
  /** The writing cursor blinks. */
  cursor: boolean;
  /** 0 → 1 → 0: the adds' underline in a revision. */
  addMark: number;
}

export interface AmbientSeatFrame {
  seat: number;
  /** The avatar's slow ring turns: the seat is thinking or reading. */
  ring: boolean;
  card: AmbientCard;
  /** What the card says. A revision shows the old words struck out and the new ones added. */
  segments: AmbientSegment[];
  /** `segments` as one string, for tests and for the screen reader's absence of it. */
  text: string;
  notes: AmbientNote[];
}

export interface AmbientFrame {
  phase: AmbientPhase;
  caption: string;
  question: string;
  /** The question and the cards, 0 → 1: the scenario fades in and out of the stage. */
  opacity: number;
  /** Reduced layout: the frame is a still slide. Nothing flies, nothing types. */
  slide: boolean;
  seats: AmbientSeatFrame[];
}

type SegmentId =
  | "think"
  | "write"
  | "seal"
  | "share1"
  | "read1"
  | "notes1"
  | "return1"
  | "revise"
  | "pill"
  | "share2"
  | "read2"
  | "notes2"
  | "converge"
  | "hold";

interface Segment {
  id: SegmentId;
  start: number;
  dur: number;
}

interface Timeline {
  segments: Segment[];
  total: number;
  /** Characters the writing seats type, and the characters each revision adds. */
  writeDur: number[];
  addChars: number[];
  ops: ReturnType<typeof diffWords>[];
  notes: [number, number];
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
const easeInOut = (p: number) => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2);
const easeOut = (p: number) => 1 - (1 - p) ** 3;
const typed = (ms: number, locale: Locale) => Math.floor((Math.max(0, ms) / 1000) * ambientCps(locale));

const cache = new Map<string, Timeline>();

function noteCounts(scenario: AmbientScenario, seats: number, round: 0 | 1): number {
  let most = 1;
  for (const seat of scenario.seats.slice(0, seats)) {
    const own = seat.notes.slice(round * 2, round * 2 + 2).length;
    most = Math.max(most, own);
  }
  return most;
}

function flightSpan(seats: number): number {
  return BEAT.share + (seats - 1) * BEAT.shareStagger;
}

function build(scenario: AmbientScenario, locale: Locale, seats: number): Timeline {
  const key = `${scenario.id}:${locale}:${seats}`;
  const known = cache.get(key);
  if (known) return known;
  const live = scenario.seats.slice(0, seats);
  const writeDur = live.map((seat, index) => index * BEAT.writeStagger + BEAT.cardIn + (seat.idea[locale].length / ambientCps(locale)) * 1000);
  const ops = live.map((seat) => diffWords(seat.idea[locale], seat.revision[locale]));
  const addChars = ops.map((list) => list.reduce((sum, op) => sum + (op.kind === "add" ? op.text.length : 0), 0));
  const notes: [number, number] = [noteCounts(scenario, seats, 0), noteCounts(scenario, seats, 1)];
  const noteDur = (count: number) => BEAT.note + (count - 1) * BEAT.noteStagger + BEAT.notesHold;
  const typeDur = (Math.max(...addChars) / ambientCps(locale)) * 1000;
  const lengths: Array<[SegmentId, number]> = [
    ["think", BEAT.think],
    ["write", Math.max(...writeDur)],
    ["seal", BEAT.seal],
    ["share1", flightSpan(seats)],
    ["read1", BEAT.read1],
    ["notes1", noteDur(notes[0])],
    ["return1", flightSpan(seats)],
    ["revise", BEAT.struck + BEAT.reviseGap + typeDur + BEAT.badge + BEAT.reviseHold],
    ["pill", BEAT.pill],
    ["share2", flightSpan(seats)],
    ["read2", BEAT.read2],
    ["notes2", noteDur(notes[1])],
    ["converge", BEAT.converge],
    ["hold", BEAT.hold + BEAT.fade],
  ];
  const segments: Segment[] = [];
  let at = 0;
  for (const [id, dur] of lengths) {
    segments.push({ id, start: at, dur });
    at += dur;
  }
  const built: Timeline = { segments, total: at, writeDur, addChars, ops, notes };
  cache.set(key, built);
  return built;
}

/** How long one pass of the scenario takes. The reduced layout is a slide show of fixed length. */
export function scenarioDuration(scenario: AmbientScenario, locale: Locale, seats: number, reduced = false): number {
  return reduced ? SLIDES.length * BEAT.slide : build(scenario, locale, seats).total;
}

/** Which slot a seat's card sits in after `shift` steps clockwise. */
const slotOf = (seat: number, shift: number, seats: number) => (seat + shift) % seats;

const PHASE_OF: Record<SegmentId, AmbientPhase> = {
  think: "thinking",
  write: "writing",
  seal: "writing",
  share1: "reading",
  read1: "reading",
  notes1: "noting",
  return1: "noting",
  revise: "revising",
  pill: "round2",
  share2: "reading",
  read2: "reading",
  notes2: "noting",
  converge: "converging",
  hold: "converging",
};

function emptyCard(slot: number): AmbientCard {
  return { visible: 0, from: slot, to: slot, flight: 0, seal: 0, version: 1, flip: 0, scan: null, halo: 0, cursor: false, addMark: 0 };
}

/** The scenario's words for a seat: the idea, or the diff between idea and revision. */
function plain(text: string, hidden = ""): AmbientSegment[] {
  return text === "" && hidden === "" ? [] : [{ kind: "same", text, hidden, alpha: 1 }];
}

function joined(segments: readonly AmbientSegment[]): string {
  return segments
    .map((segment) => segment.text)
    .filter((text) => text !== "")
    .join(" ");
}

interface Slide {
  phase: AmbientPhase;
  /** Where the cards sit: 0 at home, else the shift. */
  shift: number;
  words: "none" | "idea" | "diff" | "revision";
  notesRound: 0 | 1 | null;
  halo: boolean;
}

/** The reduced layout: each phase as one still slide (§6.5). */
const SLIDES: readonly Slide[] = [
  { phase: "thinking", shift: 0, words: "none", notesRound: null, halo: false },
  { phase: "writing", shift: 0, words: "idea", notesRound: null, halo: false },
  { phase: "reading", shift: 1, words: "idea", notesRound: null, halo: false },
  { phase: "noting", shift: 1, words: "idea", notesRound: 0, halo: false },
  { phase: "revising", shift: 0, words: "diff", notesRound: 0, halo: false },
  { phase: "round2", shift: 0, words: "revision", notesRound: null, halo: false },
  { phase: "converging", shift: 0, words: "revision", notesRound: 1, halo: true },
];

function slideFrame(scenario: AmbientScenario, locale: Locale, tMs: number, seats: number): AmbientFrame {
  const total = SLIDES.length * BEAT.slide;
  const t = ((tMs % total) + total) % total;
  const index = Math.min(SLIDES.length - 1, Math.floor(t / BEAT.slide));
  const slide = SLIDES[index] as Slide;
  const { ops } = build(scenario, locale, seats);
  const live = scenario.seats.slice(0, seats);
  const frameSeats: AmbientSeatFrame[] = live.map((script, seat) => {
    const card = emptyCard(slotOf(seat, slide.shift, seats));
    card.visible = 1;
    if (slide.phase !== "thinking") card.seal = 1;
    if (slide.words === "diff") {
      card.version = 2;
      card.flip = 1;
    }
    if (slide.words === "revision") card.version = 2;
    if (slide.halo) card.halo = 1;
    const segments =
      slide.words === "none"
        ? []
        : slide.words === "idea"
          ? plain(script.idea[locale])
          : slide.words === "revision"
            ? plain(script.revision[locale])
            : (ops[seat] ?? []).map((op) => ({ kind: op.kind, text: op.text, hidden: "", alpha: op.kind === "del" ? STRUCK_ALPHA : 1 }));
    const round = slide.notesRound;
    const notes = round === null ? [] : script.notes.slice(round * 2, round * 2 + 2).map((kind) => ({ kind, pop: 1 }));
    return { seat, ring: false, card, segments, text: joined(segments), notes };
  });
  return {
    phase: slide.phase,
    caption: AMBIENT_CAPTIONS[locale][slide.phase],
    question: scenario.question[locale],
    opacity: clamp01((t - index * BEAT.slide) / BEAT.slideFade),
    slide: true,
    seats: frameSeats,
  };
}

/** The segment `t` falls in. */
function segmentAt(line: Timeline, t: number): Segment {
  let found = line.segments[0] as Segment;
  for (const segment of line.segments) {
    if (t >= segment.start) found = segment;
  }
  return found;
}

/**
 * The stage at `tMs` into a scenario, for `seats` seats (4, or 3 on a phone). Times past the end
 * wrap around, so a clock that never stops needs no bookkeeping. `reduced` returns still slides.
 */
export function ambientFrame(scenario: AmbientScenario, locale: Locale, tMs: number, seats: number, reduced = false): AmbientFrame {
  if (reduced) return slideFrame(scenario, locale, tMs, seats);
  const line = build(scenario, locale, seats);
  const t = ((tMs % line.total) + line.total) % line.total;
  const found = segmentAt(line, t);
  const local = t - found.start;
  const id = found.id;
  const revise = line.segments.find((segment) => segment.id === "revise") as Segment;
  /** The revision is over: from the pill on, the cards hold their second version. */
  const afterRevision = line.segments.findIndex((segment) => segment.id === id) > line.segments.findIndex((segment) => segment.id === "revise");
  const flightOf = (seat: number) => easeInOut(clamp01((local - seat * BEAT.shareStagger) / BEAT.share));

  const frameSeats = scenario.seats.slice(0, seats).map((script, seat): AmbientSeatFrame => {
    const card = emptyCard(seat);
    const idea = script.idea[locale];
    const ops = line.ops[seat] ?? [];
    const start = seat * BEAT.writeStagger;
    let segments: AmbientSegment[] = id === "think" || id === "write" ? [] : plain(idea);

    // The card: arrival, writing, stamp.
    if (id === "write") {
      card.visible = easeOut(clamp01((local - start) / BEAT.cardIn));
      const writing = local - start - BEAT.cardIn;
      const shown = Math.min(idea.length, typed(writing, locale));
      segments = [{ kind: "same", text: idea.slice(0, shown), hidden: idea.slice(shown), alpha: 1 }];
      card.cursor = writing >= 0 && local < (line.writeDur[seat] ?? 0);
    } else if (id !== "think") {
      card.visible = 1;
    }
    if (id === "seal") card.seal = easeOut(clamp01((local - seat * 100) / BEAT.sealStamp));
    else if (id !== "think" && id !== "write") card.seal = 1;

    // Where the card sits. Round 1 passes it one seat on, round 2 two seats on.
    if (id === "share1" || id === "share2") {
      card.from = seat;
      card.to = slotOf(seat, id === "share1" ? 1 : 2, seats);
      card.flight = flightOf(seat);
    } else if (id === "read1" || id === "notes1") {
      card.from = card.to = slotOf(seat, 1, seats);
    } else if (id === "return1") {
      card.from = slotOf(seat, 1, seats);
      card.to = seat;
      card.flight = flightOf(seat);
    } else if (id === "read2" || id === "notes2") {
      card.from = card.to = slotOf(seat, 2, seats);
    } else if (id === "converge") {
      card.from = slotOf(seat, 2, seats);
      card.to = seat;
      card.flight = flightOf(seat);
    } else {
      card.from = card.to = seat;
    }
    if (id === "read1" || id === "read2") card.scan = (local % 1600) / 1600;

    // The revision: old words struck out, new ones typed, the badge turns over.
    if (id === "revise" || afterRevision) {
      const r = id === "revise" ? local : revise.dur;
      const typeStart = BEAT.struck + BEAT.reviseGap;
      const addTotal = line.addChars[seat] ?? 0;
      const typeEnd = typeStart + (addTotal / ambientCps(locale)) * 1000;
      const shown = Math.min(addTotal, typed(r - typeStart, locale));
      card.flip = clamp01((r - typeStart) / BEAT.badge);
      card.version = card.flip >= 0.5 ? 2 : 1;
      card.addMark = r < typeStart ? 0 : r < typeEnd ? 1 : clamp01(1 - (r - typeEnd) / BEAT.addMark);
      const struck = easeInOut(clamp01(r / BEAT.struck));
      const delAlpha =
        id === "revise" ? 1 - (1 - STRUCK_ALPHA) * struck : id === "pill" ? STRUCK_ALPHA * (1 - clamp01(local / BEAT.delGone)) : 0;
      let budget = shown;
      const out: AmbientSegment[] = [];
      for (const op of ops) {
        if (op.kind === "same") out.push({ kind: "same", text: op.text, hidden: "", alpha: 1 });
        else if (op.kind === "del") {
          if (delAlpha > 0.001) out.push({ kind: "del", text: op.text, hidden: "", alpha: delAlpha });
        } else {
          const text = op.text.slice(0, budget);
          budget -= text.length;
          out.push({ kind: "add", text, hidden: op.text.slice(text.length), alpha: 1 });
        }
      }
      segments = out;
      card.cursor = id === "revise" && r >= typeStart && shown < addTotal;
    }

    // Notes: the neighbour's marks. Round 1's stay through the revision; round 2's to the end.
    const popOf = (index: number) => easeOut(clamp01((local - index * BEAT.noteStagger) / BEAT.note));
    const first = script.notes.slice(0, 2);
    const second = script.notes.slice(2, 4);
    const notes: AmbientNote[] = [];
    if (id === "notes1") first.forEach((kind, index) => notes.push({ kind, pop: popOf(index) }));
    else if (id === "return1" || id === "revise") first.forEach((kind) => notes.push({ kind, pop: 1 }));
    else if (id === "pill") first.forEach((kind) => notes.push({ kind, pop: 1 - clamp01(local / BEAT.delGone) }));
    else if (id === "notes2") second.forEach((kind, index) => notes.push({ kind, pop: popOf(index) }));
    else if (id === "converge" || id === "hold") second.forEach((kind) => notes.push({ kind, pop: 1 }));

    // The soft glow once every card is home, held to the end.
    if (id === "converge") {
      const flights = BEAT.share + (seats - 1) * BEAT.shareStagger;
      card.halo = easeInOut(clamp01((local - flights) / (BEAT.converge - flights)));
    } else if (id === "hold") {
      card.halo = 1;
    }

    return {
      seat,
      ring: id === "think" || id === "read1" || id === "read2",
      card,
      segments,
      text: joined(segments),
      notes: notes.filter((note) => note.pop > 0.001),
    };
  });

  return {
    phase: PHASE_OF[id],
    caption: AMBIENT_CAPTIONS[locale][PHASE_OF[id]],
    question: scenario.question[locale],
    // The question and the cards fade in at the start and out at the end.
    opacity: clamp01(Math.min(t / BEAT.fade, (line.total - t) / BEAT.fade)),
    slide: false,
    seats: frameSeats,
  };
}

export interface AmbientPosition {
  /** Index into the scenario list. */
  index: number;
  /** Time into that scenario. */
  local: number;
  /** Whole passes through the list so far. */
  lap: number;
}

/**
 * Maps the clock to a scenario and a time in it. The list plays in order, starting at
 * `startIndex` (a random pick at load), and wraps for as long as the clock runs.
 */
export function ambientPosition(
  scenarios: readonly AmbientScenario[],
  locale: Locale,
  elapsedMs: number,
  seats: number,
  startIndex: number,
  reduced = false,
): AmbientPosition {
  const durations = scenarios.map((scenario) => scenarioDuration(scenario, locale, seats, reduced));
  const round = durations.reduce((sum, ms) => sum + ms, 0);
  const lap = Math.floor(Math.max(0, elapsedMs) / round);
  let left = Math.max(0, elapsedMs) - lap * round;
  // Rotate so the list starts at `startIndex`.
  for (let step = 0; step < scenarios.length; step += 1) {
    const index = (startIndex + step) % scenarios.length;
    const dur = durations[index] as number;
    if (left < dur) return { index, local: left, lap };
    left -= dur;
  }
  return { index: startIndex % scenarios.length, local: 0, lap };
}
