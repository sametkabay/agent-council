import { describe, expect, it } from "vitest";
import { sampleEvents } from "@/testing/sampleEvents";
import { filterEvents, levelsFrom, logFacets, matchesFilter } from "./logFilter.ts";

const events = sampleEvents();

describe("log filter", () => {
  it("returns the whole log for an empty filter and keeps the order", () => {
    expect(filterEvents(events, {})).toEqual(events);
    expect(filterEvents(events, { levels: [], types: [], seats: [], rounds: [], text: "  " })).toEqual(events);
  });

  it("filters by level, with levelsFrom for a minimum", () => {
    const warned = filterEvents(events, { levels: levelsFrom("warn") });
    expect(warned.length).toBeGreaterThan(0);
    expect(warned.every((event) => event.lvl === "warn" || event.lvl === "error")).toBe(true);
    expect(levelsFrom("debug")).toEqual(["debug", "info", "warn", "error"]);
    expect(levelsFrom("error")).toEqual(["error"]);
  });

  it("filters by exact type and by family", () => {
    const exact = filterEvents(events, { types: ["call.retry"] });
    expect(exact.map((event) => event.type)).toEqual(["call.retry"]);
    const parse = filterEvents(events, { types: ["parse."] });
    expect(new Set(parse.map((event) => event.type))).toEqual(
      new Set(["parse.succeeded", "parse.failed", "parse.repair"]),
    );
    expect(filterEvents(events, { types: ["call"] })).toEqual([]);
  });

  it("filters by seat, including the referee, and by round", () => {
    const seatOne = filterEvents(events, { seats: [1] });
    expect(seatOne.every((event) => event.seat === 1)).toBe(true);
    const referee = filterEvents(events, { seats: ["hakem"] });
    expect(referee.length).toBeGreaterThan(0);
    expect(referee.every((event) => event.seat === "hakem")).toBe(true);
    const roundTwo = filterEvents(events, { rounds: [2] });
    expect(roundTwo.every((event) => event.round === 2)).toBe(true);
    expect(filterEvents(events, { seats: [0, 1], rounds: [1] }).every((e) => e.round === 1 && (e.seat === 0 || e.seat === 1))).toBe(true);
  });

  it("searches type, call id and data, ignoring case", () => {
    const hits = filterEvents(events, { text: "SIMULATED PROVIDER" });
    expect(hits.map((event) => event.type)).toEqual(["call.failed"]);
    expect(filterEvents(events, { text: "critique.1.0" }).length).toBeGreaterThan(1);
    expect(filterEvents(events, { text: "no such text anywhere" })).toEqual([]);
  });

  it("combines fields with AND", () => {
    const hits = filterEvents(events, { types: ["call."], levels: ["error"], seats: [0] });
    expect(hits.map((event) => event.type)).toEqual(["call.failed"]);
    const first = events[0];
    if (!first) throw new Error("empty sample");
    expect(matchesFilter(first, { rounds: [1] })).toBe(false);
  });

  it("lists the facets a filter UI can offer", () => {
    const facets = logFacets(events);
    expect(facets.types).toContain("parse.repair");
    expect(facets.seats).toEqual([0, 1, 2, "hakem"]);
    expect(facets.rounds).toEqual([1, 2]);
    expect(facets.levels).toEqual(["info", "warn", "error"]);
  });
});
