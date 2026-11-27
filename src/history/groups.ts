import type { SessionListItem } from "@/storage/db";

export type HistoryGroupId = "today" | "week" | "older";

export interface HistoryGroup {
  id: HistoryGroupId;
  items: SessionListItem[];
}

const DAY_MS = 86_400_000;

const startOfDay = (time: number): number => {
  const day = new Date(time);
  day.setHours(0, 0, 0, 0);
  return day.getTime();
};

/** Case- and diacritic-insensitive, and Turkish-aware for the dotted and dotless i. */
export function fold(text: string): string {
  return text.toLocaleLowerCase("tr").normalize("NFD").replace(/\p{M}+/gu, "").replace(/ı/g, "i");
}

/** The sessions whose question holds every word of the query. An empty query keeps all. */
export function filterSessions(items: readonly SessionListItem[], query: string): SessionListItem[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...items];
  return items.filter((item) => {
    const question = fold(item.question);
    return words.every((word) => question.includes(word));
  });
}

/**
 * Today, the six days before it ("this week"), and everything older. The order inside a group is
 * the order given (newest first from the store); empty groups are left out.
 */
export function groupSessions(items: readonly SessionListItem[], now: number): HistoryGroup[] {
  const today = startOfDay(now);
  const week = today - 6 * DAY_MS;
  const groups: Record<HistoryGroupId, SessionListItem[]> = { today: [], week: [], older: [] };
  for (const item of items) {
    const id: HistoryGroupId = item.createdAt >= today ? "today" : item.createdAt >= week ? "week" : "older";
    groups[id].push(item);
  }
  return (["today", "week", "older"] as const).filter((id) => groups[id].length > 0).map((id) => ({ id, items: groups[id] }));
}

const UNITS: ReadonlyArray<readonly [Intl.RelativeTimeFormatUnit, number]> = [
  ["day", DAY_MS],
  ["hour", 3_600_000],
  ["minute", 60_000],
];

/** "5 minutes ago", "yesterday", "3 days ago"; older than a month falls back to a short date. */
export function relativeTime(then: number, now: number, locale: string): string {
  const diff = then - now;
  const ago = Math.abs(diff);
  if (ago >= 30 * DAY_MS) return new Date(then).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" });
  const format = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  for (const [unit, size] of UNITS) {
    if (ago >= size) return format.format(Math.round(diff / size), unit);
  }
  return format.format(0, "second");
}
