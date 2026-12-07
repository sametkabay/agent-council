import en from "./text/en.json";
import { lazyByLocale, type Locale } from "@/i18n";
import { AMBIENT_CPS } from "@/ui/motion";
import { SEAT_AGENT_NAMES } from "@/stage/agentNames";

/**
 * The home screen's ambient demo is a hand-written script, not a council run (ui-ux-v2 §6.2). The
 * mock model's text ("Answer amber in round 1, seed …") looks bad on the home screen, and the
 * engine's queue speeds up under load, while this demo must stay slow and steady.
 *
 * Every scenario has four seats. An idea is 90–140 characters; its revision changes enough words
 * for the diff to be worth watching. `notes` holds one or two notes per round (rounds 1 and 2, in
 * that order), left by the neighbour who reads the card. The words are in `text/<code>.json`, one
 * file per language with the same shape as `text/en.json` (`demo/ambient/script.test.ts` checks it).
 */

export type NoteKind = "agree" | "partial" | "disagree";

export interface AmbientSeatScript {
  idea: Record<Locale, string>;
  /** Round 1 uses the first two, round 2 the next two. */
  notes: readonly NoteKind[];
  revision: Record<Locale, string>;
}

export interface AmbientScenario {
  id: string;
  question: Record<Locale, string>;
  seats: readonly AmbientSeatScript[];
}

export type AmbientPhase = "thinking" | "writing" | "reading" | "noting" | "revising" | "round2" | "converging";

/** The words of one language: the shape of `text/<code>.json`. */
export interface AmbientText {
  captions: Record<AmbientPhase, string>;
  scenarios: Record<string, { question: string; seats: readonly { idea: string; revision: string }[] }>;
}

const TEXT_LOADERS: Record<Locale, () => Promise<{ default: AmbientText }>> = {
  en: () => Promise.resolve({ default: en }),
  tr: () => import("./text/tr.json"),
  es: () => import("./text/es.json"),
  zh: () => import("./text/zh.json"),
  pt: () => import("./text/pt.json"),
  fr: () => import("./text/fr.json"),
  de: () => import("./text/de.json"),
  ja: () => import("./text/ja.json"),
  ko: () => import("./text/ko.json"),
  ru: () => import("./text/ru.json"),
};

const loadedText: Partial<Record<Locale, AmbientText>> = { en };

/** The demo's words of every language; one that has not loaded (`loadAmbientText`) reads as English. */
export const AMBIENT_TEXT: Record<Locale, AmbientText> = lazyByLocale((locale) => loadedText[locale] ?? en);

export function isAmbientTextLoaded(locale: Locale): boolean {
  return loadedText[locale] !== undefined;
}

/** Fetches the demo's words for a language, once. */
export async function loadAmbientText(locale: Locale): Promise<void> {
  if (loadedText[locale]) return;
  loadedText[locale] = (await TEXT_LOADERS[locale]()).default;
}

/**
 * How much one character says, against a Latin-script language: a Chinese idea is a third as long as
 * an English one, so the writing effect types it that much slower and the scene keeps its length.
 */
export const AMBIENT_DENSITY: Partial<Record<Locale, number>> = { zh: 0.32, ja: 0.45, ko: 0.5 };

/** Characters per second of the writing effect in a language. */
export function ambientCps(locale: Locale): number {
  return AMBIENT_CPS * (AMBIENT_DENSITY[locale] ?? 1);
}

/** The scenarios' wiring: which neighbour agrees, qualifies or objects. The words come from `AMBIENT_TEXT`. */
const NOTES: Record<string, readonly (readonly NoteKind[])[]> = {
  "cafe-menu": [
    ["partial", "agree", "agree", "agree"],
    ["disagree", "partial", "partial", "agree"],
    ["agree", "agree", "partial", "agree"],
    ["agree", "partial", "agree", "agree"],
  ],
  "four-day-week": [
    ["agree", "agree", "partial", "agree"],
    ["partial", "partial", "disagree", "partial"],
    ["agree", "partial", "agree", "agree"],
    ["disagree", "agree", "partial", "agree"],
  ],
  "rewrite-or-patch": [
    ["partial", "agree", "partial", "agree"],
    ["disagree", "partial", "disagree", "partial"],
    ["agree", "agree", "agree", "partial"],
    ["agree", "partial", "agree", "agree"],
  ],
  "car-free-street": [
    ["agree", "partial", "agree", "agree"],
    ["disagree", "partial", "partial", "disagree"],
    ["agree", "agree", "partial", "agree"],
    ["partial", "agree", "partial", "agree"],
  ],
};

function words(pick: (text: AmbientText) => string): Record<Locale, string> {
  return lazyByLocale((locale) => pick(AMBIENT_TEXT[locale]));
}

/** Seat names are the demo's own, one set per language: the first four of the seats' names. */
export const AMBIENT_SEAT_NAMES: Record<Locale, readonly string[]> = lazyByLocale((locale) => SEAT_AGENT_NAMES[locale].slice(0, 4));

export const AMBIENT_SCENARIOS: readonly AmbientScenario[] = Object.entries(NOTES).map(([id, seatNotes]) => ({
  id,
  question: words((text) => text.scenarios[id]?.question ?? ""),
  seats: seatNotes.map((notes, seat) => ({
    notes,
    idea: words((text) => text.scenarios[id]?.seats[seat]?.idea ?? ""),
    revision: words((text) => text.scenarios[id]?.seats[seat]?.revision ?? ""),
  })),
}));

/** The one-line caption under the stage: it says in words what the scene is doing (not a log). */
export const AMBIENT_CAPTIONS: Record<Locale, Record<AmbientPhase, string>> = lazyByLocale((locale) => AMBIENT_TEXT[locale].captions);
