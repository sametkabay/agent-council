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
});
