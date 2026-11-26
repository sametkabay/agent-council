import type { CouncilEvent, EventLevel } from "@/core/types";
import type { Seat } from "./logFilter";

export interface LogUiFilter {
  levels: EventLevel[];
  /** Exact event types. Empty means all. */
  types: string[];
  seats: Seat[];
  rounds: number[];
  text: string;
}

export const DEFAULT_LEVELS: EventLevel[] = ["info", "warn", "error"];

export const DEFAULT_LOG_FILTER: LogUiFilter = { levels: DEFAULT_LEVELS, types: [], seats: [], rounds: [], text: "" };

export const ALL_LEVELS: readonly EventLevel[] = ["debug", "info", "warn", "error"];
export const ROW_WIDE = 40;
export const ROW_COMPACT = 56;
/** Under this width of the log itself the two-line row layout is used. */
export const COMPACT_BELOW_PX = 480;
export const FALLBACK_VIEWPORT = 400;
export const SEARCH_DELAY_MS = 150;

export function countActiveFilters(filter: LogUiFilter): number {
  const levelsChanged = filter.levels.length !== DEFAULT_LEVELS.length || filter.levels.some((level) => !DEFAULT_LEVELS.includes(level));
  return (levelsChanged ? 1 : 0) + (filter.types.length > 0 ? 1 : 0) + (filter.seats.length > 0 ? 1 : 0) + (filter.rounds.length > 0 ? 1 : 0) + (filter.text.trim() !== "" ? 1 : 0);
}

export function toggle<T>(list: readonly T[], value: T): T[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

/** Index of the last row whose `seq` is at most `seq`, or -1. */
export function indexAtSeq(rows: readonly CouncilEvent[], seq: number): number {
  let low = 0;
  let high = rows.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if ((rows[mid] as CouncilEvent).seq <= seq) low = mid + 1;
    else high = mid;
  }
  return low - 1;
}

