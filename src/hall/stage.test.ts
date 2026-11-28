import { describe, expect, it } from "vitest";
import { CouncilError, runCouncil } from "@/core/engine";
import { createMockModel } from "@/core/mockModel";
import type { CouncilEvent, ModelClient } from "@/core/types";
import { initialStage, reduceAll, reduceStage, type StageState } from "./stage.ts";

async function session(count = 3, rounds = 2, options: { limit?: number; hakem?: string | null } = {}) {
  const result = await runCouncil(
    {
      question: "Pick one.",
      agentCount: count,
      rounds,
      seed: 7,
      hakemProfileId: options.hakem ?? null,
      ...(options.limit === undefined ? {} : { summarizeOverChars: options.limit }),
    },
    createMockModel(7),
  );
  return result;
}

function until(events: readonly CouncilEvent[], stop: (event: CouncilEvent) => boolean, count: number): StageState {
  let state = initialStage(count);
  for (const event of events) {
    state = reduceStage(state, event);
    if (stop(event)) return state;
  }
  throw new Error("never reached");
}

describe("stage reducer", () => {
  it("draws the whole protocol from events alone", async () => {
    const result = await session(3, 2);
    const state = reduceAll(result.events);
    expect(state.status).toBe("completed");
    expect(state.count).toBe(3);
    expect(state.rounds).toBe(2);
    expect(state.winnerSeat).toBe(result.winnerSeat);
    expect(state.ranking?.map((row) => row.seat)).toEqual(result.ranking.map((row) => row.seat));
    expect(state.gavel).toBeGreaterThanOrEqual(4);
    for (const seat of state.seats) {
      expect(seat.score).not.toBeNull();
      expect(seat.version).toBe(2);
      expect(seat.text).toContain("Revised round 2");
      const tally = seat.tally!;
      expect(tally.accept + tally.partial + tally.reject).toBe(2);
      expect(seat.paper).toBe(seat.seat === result.winnerSeat ? "home" : "none");
    }
    expect(state.notes.at(-1)?.kind).toBe("winner");
    expect(state.notes.at(-1)?.seat).toBe(result.winnerSeat);
  });

  it("collects, shuffles and deals one deck per seat", async () => {
    const result = await session(4, 2);
    const written = until(result.events, (e) => e.type === "phase.completed" && e.phase === "answer", 4);
    expect(written.deck.count).toBe(4);
    expect(written.seats.every((seat) => seat.paper === "deck")).toBe(true);

    const dealt = until(result.events, (e) => e.type === "phase.started" && e.phase === "critique", 4);
    expect(dealt.deck.labels).toHaveLength(4);
    expect(dealt.deck.labels).toEqual([...(dealt.deck.labels ?? [])].sort());
    expect(dealt.deck.shuffles).toBe(1);
    for (const seat of dealt.seats) {
      expect(seat.hand).toBe(3);
      expect(seat.handKind).toBe("answers");
      expect(seat.status).toBe("reading");
      expect(seat.read).toEqual({ k: 0, m: 3 });
    }

    const read = until(result.events, (e) => e.type === "phase.completed" && e.phase === "critique", 4);
    expect(read.seats.every((seat) => seat.hand === 0 && seat.paper === "deck")).toBe(true);
    expect(read.seats.every((seat) => seat.read?.k === 3)).toBe(true);

    const back = until(result.events, (e) => e.type === "phase.started" && e.phase === "revise", 4);
    expect(back.seats.every((seat) => seat.hand === 3 && seat.handKind === "notes")).toBe(true);
    expect(back.seats.every((seat) => seat.kind === "revision" && seat.status === "writing")).toBe(true);
    expect(back.banner?.round).toBe(2);
  });

  it("shuffles only before scoring, never before revising", async () => {
    const result = await session(3, 3);
    const final = reduceAll(result.events);
    expect(final.deck.shuffles).toBe(3);
  });

  it("opens a banner for every round", async () => {
    const result = await session(2, 3);
    const banners = new Set<number>();
    let state = initialStage(2);
    for (const event of result.events) {
      state = reduceStage(state, event);
      if (state.banner) banners.add(state.banner.id);
    }
    expect([...banners]).toHaveLength(3);
  });

  it("closes the banner when its phase ends and leaves none on a finished table", async () => {
    const result = await session(3, 2);
    let state = initialStage(3);
    for (const event of result.events) {
      state = reduceStage(state, event);
      if (event.type === "phase.completed" && (event.phase === "answer" || event.phase === "revise")) {
        expect(state.banner).toBeNull();
      }
      if (event.type === "critique.submitted") expect(state.banner).toBeNull();
    }
    expect(state.status).toBe("completed");
    expect(state.banner).toBeNull();
    expect(reduceAll(result.events).banner).toBeNull();
  });

  it("tracks a referee that shortens, one that fails and one that is skipped", async () => {
    const used = await session(2, 2, { hakem: "ref", limit: 30 });
    expect(reduceAll(used.events).referee).toBe("done");
    expect(reduceAll(used.events).notes.map((note) => note.kind)).toContain("referee");

    const skipped = await session(2, 2, { hakem: "ref" });
    expect(reduceAll(skipped.events).referee).toBe("skipped");

    const none = await session(2, 2);
    const state = reduceAll(none.events);
    expect(state.referee).toBe("skipped");

    const hakem: ModelClient = {
      async complete(request) {
        if (request.phase === "referee") throw new Error("boom");
        return createMockModel(7).complete(request);
      },
    };
    const failed = await runCouncil(
      { question: "Pick one.", agentCount: 2, rounds: 2, seed: 7, hakemProfileId: "ref", summarizeOverChars: 30 },
      hakem,
    );
    const end = reduceAll(failed.events);
    expect(end.referee).toBe("failed");
    expect(end.status).toBe("completed");
    expect(end.notes.map((note) => note.kind)).toContain("refereeFailed");
  });

  it("marks a seat that failed for good, and clears it when a retry works", async () => {
    let calls = 0;
    const flaky: ModelClient = {
      async complete(request) {
        if (request.seat === 1 && request.phase === "answer") {
          calls += 1;
          if (calls === 1) throw new Error("rate limited");
        }
        return createMockModel(3).complete(request);
      },
    };
    const retried = await runCouncil(
      { question: "Pick one.", agentCount: 2, rounds: 2, seed: 3, hakemProfileId: null },
      flaky,
      { maxRetries: 1 },
    );
    const seat = reduceAll(retried.events, 2).seats[1]!;
    expect(seat.failed).toBe(false);
    expect(seat.retry).toBeNull();
    const midway = until(retried.events, (e) => e.type === "call.retry", 2);
    expect(midway.seats[1]?.retry).toBe(2);
    expect(midway.seats[1]?.failed).toBe(false);
    expect(midway.notes.some((note) => note.kind === "seatFailed")).toBe(false);

    const broken: ModelClient = {
      async complete(request) {
        if (request.seat === 0 && request.phase === "answer") throw new Error("quota");
        return createMockModel(3).complete(request);
      },
    };
    const error = await runCouncil(
      { question: "Pick one.", agentCount: 3, rounds: 2, seed: 3, hakemProfileId: null },
      broken,
    ).catch((failure: unknown) => failure as CouncilError);
    const state = reduceAll((error as CouncilError).events, 3);
    expect(state.status).toBe("failed");
    expect(state.phase).toBe("failed");
    expect(state.failure).toMatch(/quota/);
    expect(state.seats[0]?.failed).toBe(true);
    expect(state.seats[0]?.status).toBe("failed");
    expect(state.notes.map((note) => note.kind)).toEqual(expect.arrayContaining(["seatFailed", "sessionFailed"]));
    expect(state.notes.find((note) => note.kind === "seatFailed")?.seat).toBe(0);
  });

  it("counts streamed characters only when the adapter streams", () => {
    const base = {
      v: 1,
      sid: "s",
      seq: 1,
      ts: 0,
      t: 0,
      cls: "trace",
      lvl: "debug",
      round: 1,
      phase: "answer",
      call: "answer.1.0",
      att: 1,
      parent: null,
    } as const;
    let state = initialStage(2);
    state = reduceStage(state, { ...base, type: "call.delta", seat: 0, data: { chars: 40 } });
    state = reduceStage(state, { ...base, type: "call.delta", seat: 0, data: { text: "abcde" } });
    state = reduceStage(state, { ...base, type: "call.delta", seat: "hakem", data: { chars: 9 } });
    expect(state.seats[0]?.typed).toBe(45);
    expect(state.seats[1]?.typed).toBeNull();
  });

  it("ignores events that do not draw anything", () => {
    const state = initialStage(2);
    const event = { v: 1, sid: "s", seq: 1, ts: 0, t: 0, type: "parse.succeeded", cls: "core", lvl: "info", round: 1, phase: "answer", seat: 0, call: null, att: 1, parent: null, data: {} } as const;
    expect(reduceStage(state, event)).toBe(state);
  });
});
