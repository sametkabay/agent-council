import type { CouncilEvent, EventLevel } from "@/core/types";

export type Seat = number | "hakem";

/**
 * Every field is optional and an empty list means "do not filter on this". Fields combine with
 * AND; the values inside one list combine with OR.
 */
export interface LogFilter {
  levels?: readonly EventLevel[];
  /** Exact (`call.failed`) or a family ending in a dot (`parse.`). */
  types?: readonly string[];
  seats?: readonly Seat[];
  rounds?: readonly number[];
  /** Case-insensitive, matched against type, call id and the JSON of `data`. */
  text?: string;
}

const LEVEL_ORDER: readonly EventLevel[] = ["debug", "info", "warn", "error"];

/** `warn` and above, for example. */
export function levelsFrom(minimum: EventLevel): EventLevel[] {
  return LEVEL_ORDER.slice(LEVEL_ORDER.indexOf(minimum));
}

function typeMatches(type: string, wanted: string): boolean {
  return wanted.endsWith(".") ? type.startsWith(wanted) : type === wanted;
}

export function matchesFilter(event: CouncilEvent, filter: LogFilter, needle = textNeedle(filter)): boolean {
  if (filter.levels?.length && !filter.levels.includes(event.lvl)) return false;
  if (filter.types?.length && !filter.types.some((wanted) => typeMatches(event.type, wanted))) return false;
  if (filter.seats?.length && (event.seat === null || !filter.seats.includes(event.seat))) return false;
  if (filter.rounds?.length && (event.round === null || !filter.rounds.includes(event.round))) return false;
  if (needle !== "") {
    const haystack = `${event.type}\n${event.call ?? ""}\n${JSON.stringify(event.data)}`.toLowerCase();
    if (!haystack.includes(needle)) return false;
  }
  return true;
}

function textNeedle(filter: LogFilter): string {
  return (filter.text ?? "").trim().toLowerCase();
}

/** The events that pass the filter, in the original order. Pure. */
export function filterEvents(events: readonly CouncilEvent[], filter: LogFilter): CouncilEvent[] {
  const needle = textNeedle(filter);
  return events.filter((event) => matchesFilter(event, filter, needle));
}

export interface LogFacets {
  types: string[];
  seats: Seat[];
  rounds: number[];
  levels: EventLevel[];
}

/** The values a filter UI can offer for this log. */
export function logFacets(events: readonly CouncilEvent[]): LogFacets {
  const types = new Set<string>();
  const seats = new Set<Seat>();
  const rounds = new Set<number>();
  const levels = new Set<EventLevel>();
  for (const event of events) {
    types.add(event.type);
    if (event.seat !== null) seats.add(event.seat);
    if (event.round !== null) rounds.add(event.round);
    levels.add(event.lvl);
  }
  return {
    types: [...types].sort(),
    seats: [...seats].sort((a, b) => (a === "hakem" ? 1 : b === "hakem" ? -1 : a - b)),
    rounds: [...rounds].sort((a, b) => a - b),
    levels: LEVEL_ORDER.filter((level) => levels.has(level)),
  };
}
