import { describe, expect, it } from "vitest";
import { makeEvent, sampleEvents } from "@/testing/sampleEvents";
import { ALL_CALLS, callFacets, callRows, currentCall, nextPhaseSeq, previousPhaseSeq, selectCalls } from "./calls";

describe("call rows", () => {
  const events = sampleEvents();
  const rows = callRows(events);

  it("lists every call of the sample with a status and a duration", () => {
    // answer r1, critique r1, revision r2, critique r2 (3 seats each) and the referee.
    expect(rows).toHaveLength(13);
    const failedThenRetried = rows.find((row) => row.call === "critique.1.0")!;
    expect(failedThenRetried.attempts).toBe(2);
    expect(failedThenRetried.status).toBe("done");
    expect(failedThenRetried.durationMs).toBeGreaterThan(0);
    expect(rows.find((row) => row.call === "referee.2.hakem")?.status).toBe("done");
  });

  it("shows a failed call that is about to retry as retry, and a lone failure as failed", () => {
    const base = { call: "answer.1.0", phase: "answer" as const, round: 1, seat: 0 };
    const started = makeEvent(1, "call.started", { ...base, att: 1 });
    const failed = makeEvent(2, "call.failed", { ...base, att: 1, lvl: "error" });
    expect(callRows([started])[0]?.status).toBe("running");
    expect(callRows([started, failed])[0]?.status).toBe("failed");
    const retry = makeEvent(3, "call.retry", { ...base, att: 1 });
    expect(callRows([started, failed, retry])[0]?.status).toBe("retry");
    const second = makeEvent(4, "call.started", { ...base, att: 2 });
    expect(callRows([started, failed, retry, second])[0]?.status).toBe("retry");
  });

  it("marks a referee call failed from its summary event", () => {
    const base = { call: "referee.2.hakem", phase: "referee" as const, round: 2, seat: "hakem" as const };
    const rows2 = callRows([makeEvent(1, "referee.summary.started", base), makeEvent(2, "referee.summary.failed", { ...base, lvl: "warn" })]);
    expect(rows2[0]?.status).toBe("failed");
  });

  it("filters by seat, phase and round, and offers only what the log has", () => {
    expect(selectCalls(rows, ALL_CALLS)).toHaveLength(rows.length);
    expect(selectCalls(rows, { ...ALL_CALLS, seat: 1 }).every((row) => row.seat === 1)).toBe(true);
    expect(selectCalls(rows, { ...ALL_CALLS, phase: "revise", round: 2 }).map((row) => row.call)).toEqual(["revise.2.0", "revise.2.1", "revise.2.2"]);
    const facets = callFacets(rows);
    expect(facets.seats).toEqual([0, 1, 2, "hakem"]);
    expect(facets.phases).toEqual(["answer", "critique", "revise", "referee"]);
    expect(facets.rounds).toEqual([1, 2]);
  });

  it("finds the call at a position and the phase boundaries", () => {
    expect(currentCall(events.slice(0, 2))).toBeNull();
    expect(currentCall(events.slice(0, 5))).toBe("answer.1.0");
    expect(nextPhaseSeq(events, 0)).toBe(3);
    expect(nextPhaseSeq(events, 3)).toBe(17);
    expect(nextPhaseSeq(events, 200)).toBeNull();
    expect(previousPhaseSeq(events, 17)).toBe(3);
    expect(previousPhaseSeq(events, 3)).toBe(0);
  });
});
