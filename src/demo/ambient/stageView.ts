import type { StatusKey } from "@/stage/status";
import type { AmbientLayout } from "./geometry";
import type { AmbientFrame, AmbientSegment } from "./timeline";

/**
 * What the v3 stage draws from an `AmbientFrame` (ui-ux-v3 §3, §4.1). The timeline stays the same
 * pure function of time; these helpers only read it: which round it is, what each seat's status
 * chip says, and how a card's text is layered so that no line ever moves under the reader.
 */

/** Round 2 starts once the revision is in: from the "Round 2 begins" beat to the end. */
export function ambientRound(frame: AmbientFrame): 1 | 2 {
  if (frame.phase === "revising") return 1;
  return frame.seats[0]?.card.version === 2 ? 2 : 1;
}

export interface AmbientSeatStatus {
  status: StatusKey;
  /** A reader holds this seat's paper: "Reading ← ▲". */
  from?: number;
}

/** The seat whose paper sits with (or flies to or from) `seat`, if any. */
function holderOf(frame: AmbientFrame, seat: number): number | undefined {
  const owner = frame.seats.find((other) => other.seat !== seat && (other.card.to === seat || other.card.from === seat));
  return owner?.seat;
}

/** The status chip of one seat, in the words of the status vocabulary (§3.4). */
export function ambientSeatStatus(frame: AmbientFrame, seat: number): AmbientSeatStatus {
  const own = frame.seats[seat];
  if (!own) return { status: "waiting" };
  switch (frame.phase) {
    case "thinking":
      return { status: "thinking" };
    case "writing":
      if (frame.slide) return { status: "writing" };
      if (own.text === "") return { status: "thinking" };
      return { status: own.card.cursor ? "writing" : "done" };
    case "reading":
    case "noting": {
      const from = holderOf(frame, seat);
      return from === undefined ? { status: "reading" } : { status: "reading", from };
    }
    case "revising":
      if (frame.slide) return { status: "writing" };
      return { status: own.card.cursor || own.card.version === 1 ? "writing" : "done" };
    default:
      return { status: "done" };
  }
}

export interface CardLayer {
  segments: AmbientSegment[];
  /** 0 → 1. Layers share one grid cell; only their opacity changes, so the text never moves. */
  opacity: number;
  /** Phone revision: added words are bold and accented, struck words are not shown (§4.1). */
  plainAdds?: boolean;
}

const has = (segments: readonly AmbientSegment[], kind: AmbientSegment["kind"]) => segments.some((segment) => segment.kind === kind);
const full = (segment: AmbientSegment): AmbientSegment => ({ ...segment, text: segment.text + segment.hidden, hidden: "" });

/**
 * How a card's text is drawn. One layer most of the time. Two stacked layers cross-fade where a
 * reflow would otherwise move the words a reader is on (a layout shift, B15):
 * - phone, while revising: the idea fades out and the revision fades in as its words are typed;
 * - desktop, while revising: the marked-up text (struck and added words) fades in over the idea;
 * - desktop, as "Round 2" begins: the struck words leave by fading the marked-up text into the clean one.
 */
export function cardLayers(segments: readonly AmbientSegment[], layout: AmbientLayout, phase: AmbientFrame["phase"]): CardLayer[] {
  const revised = has(segments, "add") || has(segments, "del");
  if (!revised) return [{ segments: [...segments], opacity: 1 }];

  if (layout === "stack") {
    const idea = segments.filter((segment) => segment.kind !== "add").map((segment) => ({ ...segment, kind: "same" as const, alpha: 1 }));
    const revision = segments.filter((segment) => segment.kind !== "del").map(full);
    const adds = segments.filter((segment) => segment.kind === "add");
    const total = adds.reduce((sum, segment) => sum + segment.text.length + segment.hidden.length, 0);
    const shown = adds.reduce((sum, segment) => sum + segment.text.length, 0);
    const mix = phase === "revising" && total > 0 ? shown / total : 1;
    if (mix >= 1) return [{ segments: revision, opacity: 1, plainAdds: true }];
    if (mix <= 0) return [{ segments: idea, opacity: 1 }];
    return [
      { segments: idea, opacity: 1 - mix },
      { segments: revision, opacity: mix, plainAdds: true },
    ];
  }

  const adds = segments.filter((segment) => segment.kind === "add");
  if (phase === "revising" && adds.some((segment) => segment.hidden !== "")) {
    // The added words do not type into the middle of a line (that pushes the rest along): the
    // marked-up text fades in over the idea with its struck words, as fast as it would have typed.
    const total = adds.reduce((sum, segment) => sum + segment.text.length + segment.hidden.length, 0);
    const mix = total > 0 ? adds.reduce((sum, segment) => sum + segment.text.length, 0) / total : 1;
    const before = segments.filter((segment) => segment.kind !== "add");
    const after = segments.map(full);
    if (mix <= 0) return [{ segments: before, opacity: 1 }];
    return [
      { segments: before, opacity: 1 - mix },
      { segments: after, opacity: mix },
    ];
  }
  const dels = segments.filter((segment) => segment.kind === "del");
  if (phase !== "round2" || dels.length === 0) return [{ segments: [...segments], opacity: 1 }];
  // The struck words fade from their revision alpha (0.4) to nothing; the clean text takes their place.
  const struck = Math.min(1, Math.max(0, (dels[0]?.alpha ?? 0) / 0.4));
  return [
    { segments: [...segments], opacity: struck },
    { segments: segments.filter((segment) => segment.kind !== "del"), opacity: 1 - struck },
  ];
}
