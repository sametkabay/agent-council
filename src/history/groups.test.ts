import { describe, expect, it } from "vitest";
import type { SessionListItem } from "@/storage/db";
import { filterSessions, fold, groupSessions, relativeTime } from "./groups";

const NOW = new Date(2026, 10, 27, 15, 30).getTime();
const at = (days: number, hours = 0) => NOW - days * 86_400_000 - hours * 3_600_000;

function item(sid: string, createdAt: number, question = `Question ${sid}`): SessionListItem {
  return { sid, createdAt, question, status: "completed", winnerSeat: 0, winnerLabel: "GPT" };
}

describe("groupSessions", () => {
  it("splits into today, this week and earlier, keeps the order and drops empty groups", () => {
    const groups = groupSessions([item("a", at(0, 1)), item("b", at(1)), item("c", at(5)), item("d", at(7)), item("e", at(40))], NOW);
    expect(groups.map((group) => [group.id, group.items.map((i) => i.sid)])).toEqual([
      ["today", ["a"]],
      ["week", ["b", "c"]],
      ["older", ["d", "e"]],
    ]);
    expect(groupSessions([item("x", at(0))], NOW).map((group) => group.id)).toEqual(["today"]);
    expect(groupSessions([], NOW)).toEqual([]);
  });

  it("puts just after midnight in today and just before it in the week", () => {
    const midnight = new Date(2026, 10, 27, 0, 0, 0).getTime();
    expect(groupSessions([item("a", midnight), item("b", midnight - 1)], NOW).map((g) => g.id)).toEqual(["today", "week"]);
  });
});

describe("filterSessions", () => {
  const items = [item("a", 1, "Which database for the cache?"), item("b", 2, "İstanbul'da hangi semt?"), item("c", 3, "Rewrite in Rust")];

  it("keeps everything for an empty or blank query", () => {
    expect(filterSessions(items, "")).toHaveLength(3);
    expect(filterSessions(items, "   ")).toHaveLength(3);
  });

  it("matches every word, in any order, ignoring case", () => {
    expect(filterSessions(items, "CACHE database").map((i) => i.sid)).toEqual(["a"]);
    expect(filterSessions(items, "rust nothing")).toEqual([]);
  });

  it("is Turkish-aware: dotted and dotless i and diacritics fold together", () => {
    expect(filterSessions(items, "istanbul").map((i) => i.sid)).toEqual(["b"]);
    expect(filterSessions(items, "İSTANBUL").map((i) => i.sid)).toEqual(["b"]);
    expect(fold("ISPARTA")).toBe(fold("ısparta"));
  });
});

describe("relativeTime", () => {
  it("speaks in minutes, hours and days", () => {
    expect(relativeTime(NOW - 5 * 60_000, NOW, "en")).toBe("5 minutes ago");
    expect(relativeTime(at(0, 3), NOW, "en")).toBe("3 hours ago");
    expect(relativeTime(at(1), NOW, "en")).toBe("yesterday");
    expect(relativeTime(at(3), NOW, "en")).toBe("3 days ago");
    expect(relativeTime(NOW - 5 * 60_000, NOW, "tr")).toBe("5 dakika önce");
  });

  it("says now for the last minute, and gives a date after a month", () => {
    expect(relativeTime(NOW - 10_000, NOW, "en")).toBe("now");
    expect(relativeTime(at(45), NOW, "en")).toMatch(/2026/);
  });
});
