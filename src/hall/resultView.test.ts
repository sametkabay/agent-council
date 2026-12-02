import { describe, expect, it } from "vitest";
import { createMockModel } from "@/core/mockModel";
import { runCouncil } from "@/core/engine";
import type { CouncilEvent, ModelClient } from "@/core/types";
import { buildResultView, failedSeatOf } from "./resultView.ts";

describe("buildResultView", () => {
  it("orders winner first and uses the session's own threshold", async () => {
    const result = await runCouncil(
      { question: "Q?", seed: 4, hakemProfileId: null, summarizeOverChars: 10 },
      createMockModel(4),
    );
    const view = buildResultView(result.events);
    expect(view.winner?.seat).toBe(result.winnerSeat);
    expect(view.threshold).toBe(10);
    expect([view.winner, ...view.others].map((a) => a?.rank)).toEqual([1, 2, 3]);
    expect(view.winner?.text).toBe(result.winnerText);
    expect(view.question).toBe("Q?");
    expect(view.winner?.long).toBe(true);
  });

  it("reads the judges' agreement and one stats row per seat from the events", async () => {
    const result = await runCouncil({ question: "Q?", seed: 4, hakemProfileId: null }, createMockModel(4));
    const view = buildResultView(result.events);
    expect(view.consensus).not.toBeNull();
    expect(view.consensus?.level).toBe(view.consensus!.w >= 0.66 ? "high" : view.consensus!.w >= 0.33 ? "medium" : "low");
    expect(view.seatStats.map((row) => row.seat)).toEqual([0, 1, 2]);
    for (const row of view.seatStats) {
      expect(row.calls).toBeGreaterThan(0);
      expect(row.words).toBeGreaterThan(0);
      expect(row.rank).not.toBeNull();
    }
    expect(view.seatStats.find((row) => row.rank === 1)?.seat).toBe(view.winner?.seat);
  });

  it("has no consensus and no seat statistics for an empty or unfinished log", () => {
    const view = buildResultView([]);
    expect(view.consensus).toBeNull();
    expect(view.seatStats).toEqual([]);
  });

  it("falls back to the documented threshold and survives an empty log", () => {
    const view = buildResultView([]);
    expect(view.threshold).toBe(2400);
    expect(view.winner).toBeNull();
    expect(view.why).toBeNull();
    expect(view.others).toEqual([]);
  });

  describe("failed seat", () => {
    const council = { question: "Pick one.", agentCount: 3, rounds: 2, seed: 3, hakemProfileId: null };

    it("names the seat whose call gave up", async () => {
      const broken: ModelClient = {
        async complete(request) {
          if (request.seat === 1 && request.phase === "answer") throw new Error("quota");
          return createMockModel(3).complete(request);
        },
      };
      const error = await runCouncil(council, broken).catch((failure: unknown) => failure as { events: never[] });
      const view = buildResultView(error.events);
      expect(view.status).toBe("failed");
      expect(view.failedSeat).toBe(1);
      expect(failedSeatOf(error.events)).toBe(1);
    });

    it("names the seat the session failure message names when two seats fail together", async () => {
      const broken: ModelClient = {
        async complete(request) {
          if ((request.seat === 1 || request.seat === 2) && request.phase === "answer") throw new Error(`down ${request.seat}`);
          return createMockModel(3).complete(request);
        },
      };
      const error = await runCouncil(council, broken).catch((failure: unknown) => failure as { events: never[] });
      const events = error.events as CouncilEvent[];
      expect(events.filter((event) => event.type === "call.failed").map((event) => event.seat)).toEqual([1, 2]);
      const failed = events.find((event) => event.type === "session.failed");
      expect(failed?.data.message).toContain("down 1");
      expect(failedSeatOf(events)).toBe(1);
      expect(buildResultView(events).failedSeat).toBe(1);
    });

    it("falls back to the lowest seat of the last failing phase when the message names no call", async () => {
      const broken: ModelClient = {
        async complete(request) {
          if (request.seat !== 2 && request.phase === "answer") throw new Error("down");
          return createMockModel(3).complete(request);
        },
      };
      const error = await runCouncil(council, broken).catch((failure: unknown) => failure as { events: never[] });
      const events = (error.events as CouncilEvent[]).map((event) =>
        event.type === "session.failed" ? { ...event, data: { ...event.data, message: "something else" } } : event,
      );
      expect(failedSeatOf(events)).toBe(0);
    });

    it("does not blame a call that failed and then succeeded on a retry", async () => {
      let tries = 0;
      const flaky: ModelClient = {
        async complete(request) {
          if (request.seat === 2 && request.phase === "answer" && tries++ === 0) throw new Error("blip");
          return createMockModel(3).complete(request);
        },
      };
      const result = await runCouncil(council, flaky, { maxRetries: 1 });
      expect(result.events.some((event) => event.type === "call.failed")).toBe(true);
      expect(failedSeatOf(result.events)).toBeNull();
      expect(buildResultView(result.events).failedSeat).toBeNull();
    });

    it("is null when no call is to blame", () => {
      expect(buildResultView([]).failedSeat).toBeNull();
    });
  });

  describe("why the winner won (B9)", () => {
    /** A log with a final ranking and nothing else the view needs. */
    const ranked = (rows: Array<{ seat: number; median: number; borda: number }>): CouncilEvent[] => {
      const base = { v: 1, sid: "S", ts: 1, t: 1, cls: "core", lvl: "info", round: null, phase: null, seat: null, call: null, att: null, parent: null } as const;
      return [
        { ...base, seq: 0, type: "session.created", data: { question: "Q?", seed: 1, config: { agentCount: rows.length, rounds: 2 } } },
        { ...base, seq: 1, type: "ranking.final", data: { ranking: rows.map((row) => ({ ...row, votes: 2 })), winnerSeat: rows[0]!.seat } },
        { ...base, seq: 2, type: "session.completed", data: {} },
      ] as unknown as CouncilEvent[];
    };

    it("a score ahead of the rest is simply the highest", () => {
      expect(buildResultView(ranked([{ seat: 2, median: 8.7, borda: 2 }, { seat: 0, median: 8, borda: 1 }, { seat: 1, median: 7, borda: 0 }])).why).toEqual({ kind: "top", median: 8.7 });
    });

    it("a tied score that the judges' ranking separates says the ranking did it, and against whom", () => {
      expect(buildResultView(ranked([{ seat: 2, median: 8.5, borda: 2 }, { seat: 1, median: 8.5, borda: 1 }, { seat: 0, median: 7.5, borda: 0 }])).why).toEqual({ kind: "ranked", median: 8.5, rank: 2 });
    });

    it("a tie in both is told as a tie", () => {
      expect(buildResultView(ranked([{ seat: 0, median: 8, borda: 1 }, { seat: 1, median: 8, borda: 1 }])).why).toEqual({ kind: "tie", median: 8 });
    });
  });

  describe("a session that did not finish", () => {
    const council = { question: "Pick one.", agentCount: 3, rounds: 2, seed: 3, hakemProfileId: null };
    const broken = (message: string): ModelClient => ({
      async complete(request) {
        if (request.seat === 1 && request.phase === "answer") throw new Error(message);
        return createMockModel(3).complete(request);
      },
    });

    it("names the call, the reason, the seats that finished and the answers they gave", async () => {
      const error = await runCouncil(council, broken("HTTP 400: The model does not exist")).catch((failure: unknown) => failure as { events: never[] });
      const view = buildResultView(error.events);
      expect(view.failedCall).toMatchObject({ seat: 1, phase: "answer", round: 1 });
      expect(view.failedCall?.call).toBe("answer.1.1");
      expect(view.reason).toEqual({ kind: "model_not_found", status: 400 });
      expect(view.seats).toEqual([
        { seat: 0, state: "done" },
        { seat: 1, state: "failed" },
        { seat: 2, state: "done" },
      ]);
      expect(view.completed.map((item) => item.seat)).toEqual([0, 2]);
      expect(view.progress).toEqual({ done: 2, total: 3 });
      expect(view.winner).toBeNull();
    });

    it("tells a stop from a failure: nobody to blame, no reason", async () => {
      const error = await runCouncil(council, broken("Cancelled")).catch((failure: unknown) => failure as { events: never[] });
      const view = buildResultView(error.events);
      expect(view.stopped).toBe(true);
      expect(view.failedCall).toBeNull();
      expect(view.reason).toBeNull();
    });

    it("a finished session has no failure and no unfinished seats", async () => {
      const result = await runCouncil({ ...council, hakemProfileId: null }, createMockModel(3));
      const view = buildResultView(result.events);
      expect(view.reason).toBeNull();
      expect(view.failedCall).toBeNull();
      expect(view.seats).toEqual([]);
      expect(view.completed).toEqual([]);
      expect(view.agents).toBe(3);
      expect(view.rounds).toBe(2);
      expect(view.ranked.map((answer) => answer.rank)).toEqual([1, 2, 3]);
    });
  });

  describe("what changed", () => {
    it("counts the words the winner's revision added and removed, and its accepted notes; none when it never revised", async () => {
      const result = await runCouncil({ question: "Q?", seed: 4, agentCount: 3, rounds: 2, hakemProfileId: null }, createMockModel(4));
      const view = buildResultView(result.events);
      // Seed 4 of the mock model: the winner adds three words, drops none, and takes in four notes without accepting any.
      expect(view.changes).toMatchObject({ added: 3, removed: 0, accepted: 0 });
      expect(view.changes?.notes).toHaveLength(4);
      expect(view.changes?.draft).not.toBe(view.changes?.revised);
    });

    it("is null without a winner", () => {
      expect(buildResultView([]).changes).toBeNull();
    });
  });
});
