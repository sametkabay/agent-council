import { describe, expect, it } from "vitest";
import { makeEvent, sampleEvents } from "@/testing/sampleEvents";
import { buildCallView, listCalls } from "./callView.ts";

const events = sampleEvents();

describe("call list", () => {
  it("lists every call once, in log order, with its outcome", () => {
    const calls = listCalls(events);
    const ids = calls.map((item) => item.call);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids[0]).toBe("answer.1.0");
    expect(ids).toContain("referee.2.hakem");
    expect(calls.every((item) => item.outcome === "completed")).toBe(true);
    expect(calls.find((item) => item.call === "critique.1.0")?.attempts).toBe(2);
    expect(calls.find((item) => item.call === "revise.2.1")?.attempts).toBe(2);
  });

  it("reports failed and pending calls", () => {
    const log = [
      makeEvent(1, "call.started", { call: "answer.1.0", att: 1, phase: "answer", round: 1, seat: 0 }),
      makeEvent(2, "call.started", { call: "answer.1.1", att: 1, phase: "answer", round: 1, seat: 1 }),
      makeEvent(3, "call.failed", { call: "answer.1.1", att: 1, phase: "answer", round: 1, seat: 1 }),
    ];
    const byCall = Object.fromEntries(listCalls(log).map((item) => [item.call, item.outcome]));
    expect(byCall).toEqual({ "answer.1.0": "pending", "answer.1.1": "failed" });
  });
});

describe("call view", () => {
  it("returns null for an unknown call", () => {
    expect(buildCallView(events, "answer.9.9")).toBeNull();
  });

  it("shows prompt, output and metrics of an answer", () => {
    const view = buildCallView(events, "answer.1.0");
    expect(view?.phase).toBe("answer");
    expect(view?.attempts).toHaveLength(1);
    expect(view?.attempts[0]?.prompt).toContain("four-day");
    expect(view?.output.text).toMatch(/^Answer /);
    expect(view?.parse.map((step) => step.kind)).toEqual(["succeeded"]);
    expect(view?.repair).toBeNull();
    expect(view?.scores).toBeNull();
    expect(view?.metrics.attempts).toBe(1);
    expect(view?.metrics.durationMs).toBeGreaterThan(0);
    expect(view?.seqs.length).toBe(view?.metrics.eventCount);
  });

  it("shows votes and the round table for a critique, and the retry after a failed call", () => {
    const view = buildCallView(events, "critique.1.0");
    expect(view?.output.votes).toHaveLength(2);
    expect(view?.output.voterLabel).toMatch(/^[A-Z]/);
    expect(view?.metrics.retries).toBe(1);
    expect(view?.attempts.map((item) => item.outcome)).toEqual(["failed", "completed"]);
    expect(view?.attempts[0]?.error).toBe("simulated provider timeout");
    expect(view?.scores?.round).toBe(1);
    expect(view?.scores?.table).toHaveLength(3);
    expect(view?.scores?.own?.seat).toBe(0);
  });

  it("shows decisions, the repair and its diff for a revision", () => {
    const view = buildCallView(events, "revise.2.1");
    expect(view?.output.decisions.length).toBeGreaterThan(0);
    expect(view?.output.diffRatio).not.toBeNull();
    expect(view?.parse.map((step) => step.kind)).toEqual(["failed", "repair", "succeeded"]);
    expect(view?.metrics.repairs).toBe(1);
    expect(view?.repair?.reason).toContain("missing_decision");
    expect(view?.repair?.failedIssues.length).toBeGreaterThan(0);
    expect(view?.repair?.promptAddition).toContain("missing decisions");
    expect(view?.repair?.promptDiffRatio).toBeGreaterThan(0);
    expect(view?.repair?.rawDiffRatio).toBeNull();
    expect(view?.attempts[1]?.repair).toBe(true);
    // A revision answers the critiques of the round before it.
    expect(view?.scores?.round).toBe(1);
  });

  it("shows the referee summary", () => {
    const view = buildCallView(events, "referee.2.hakem");
    expect(view?.output.summary?.state).toBe("completed");
    expect(view?.output.text).toMatch(/^Summary:/);
    expect(view?.scores).toBeNull();
  });

  it("shows a failed referee summary", () => {
    const log = [
      makeEvent(1, "referee.summary.started", { call: "referee.2.hakem", phase: "referee", round: 2, seat: "hakem" }),
      makeEvent(2, "referee.summary.failed", {
        call: "referee.2.hakem",
        phase: "referee",
        round: 2,
        seat: "hakem",
        data: { reason: "call_failed" },
      }),
    ];
    expect(buildCallView(log, "referee.2.hakem")?.output.summary).toEqual({ state: "failed", detail: "call_failed" });
  });

  it("joins stream deltas, raw output and stderr, and diffs raw output across a repair", () => {
    const base = { call: "revise.2.0", phase: "revise" as const, round: 2, seat: 0 };
    const log = [
      makeEvent(1, "call.started", { ...base, att: 1, data: { prompt: "P", repair: false } }),
      makeEvent(2, "call.delta", { ...base, att: 1, data: { text: "Hel" } }),
      makeEvent(3, "call.delta", { ...base, att: 1, data: { text: "lo" } }),
      makeEvent(4, "call.raw", { ...base, att: 1, data: { text: "Hello there" } }),
      makeEvent(5, "call.stderr", { ...base, att: 1, data: { text: "warn: slow" } }),
      makeEvent(6, "call.completed", { ...base, att: 1, data: { chars: 11 } }),
      makeEvent(7, "parse.failed", { ...base, att: 1, data: { issues: ["missing_decision:A"] } }),
      makeEvent(8, "parse.repair", { ...base, att: 2, data: { reason: "missing_decision:A" } }),
      makeEvent(9, "call.started", { ...base, att: 2, data: { prompt: "P more", repair: true } }),
      makeEvent(10, "call.raw", { ...base, att: 2, data: { text: "Hello there friend" } }),
      makeEvent(11, "call.completed", { ...base, att: 2, data: { chars: 18 } }),
      makeEvent(12, "parse.succeeded", { ...base, att: 2 }),
    ];
    const view = buildCallView(log, "revise.2.0");
    const [first, second] = view?.attempts ?? [];
    expect(first?.deltas).toEqual(["Hel", "lo"]);
    expect(first?.streamed).toBe("Hello");
    expect(first?.raw).toBe("Hello there");
    expect(first?.stderr).toBe("warn: slow");
    expect(second?.raw).toBe("Hello there friend");
    expect(view?.metrics.deltaChunks).toBe(2);
    expect(view?.metrics.chars).toBe(18);
    expect(view?.repair?.before).toBe("Hello there");
    expect(view?.repair?.after).toBe("Hello there friend");
    expect(view?.repair?.rawDiffRatio).toBeGreaterThan(0);
    expect(view?.repair?.promptAddition).toBe("more");
  });

  it("copes with a log cut off mid-call", () => {
    const started = events.findIndex((event) => event.type === "call.started" && event.call === "answer.1.0");
    const view = buildCallView(events.slice(0, started + 1), "answer.1.0");
    expect(view?.attempts[0]?.outcome).toBe("pending");
    expect(view?.metrics.durationMs).toBeNull();
    expect(view?.output.text).toBeNull();
  });

  it("treats a rewritten repair prompt as having no plain addition", () => {
    const base = { call: "referee.2.hakem", phase: "referee" as const, round: 2, seat: "hakem" as const };
    const log = [
      makeEvent(1, "call.started", { ...base, att: 1, data: { prompt: "first", repair: false } }),
      makeEvent(2, "call.completed", { ...base, att: 1, data: { chars: 1 } }),
      makeEvent(3, "parse.failed", { ...base, att: 1, data: { issues: ["new_number"] } }),
      makeEvent(4, "parse.repair", { ...base, att: 2, data: { reason: "new_number" } }),
      makeEvent(5, "call.started", { ...base, att: 2, data: { prompt: "different", repair: true } }),
    ];
    expect(buildCallView(log, "referee.2.hakem")?.repair?.promptAddition).toBeNull();
  });
});

describe("call duration", () => {
  const base = { call: "answer.1.0", phase: "answer" as const, round: 1, seat: 0, att: 1 };
  // What a log written before the clocks were stamped per event looks like: every event of the
  // phase has the same `t`, so only `latencyMs` knows how long the call took.
  const flat = [
    makeEvent(1, "call.started", { ...base, t: 900, data: { prompt: "p", repair: false } }),
    makeEvent(2, "call.completed", { ...base, t: 900, data: { chars: 3, latencyMs: 1500 } }),
  ];

  it("reads the measured latencyMs, not the event clock", () => {
    const view = buildCallView(flat, "answer.1.0");
    expect(view?.attempts[0]?.durationMs).toBe(1500);
    expect(view?.metrics.durationMs).toBe(1500);
  });

  it("falls back to the event clock when an old record has no latencyMs", () => {
    const old = [flat[0]!, makeEvent(2, "call.completed", { ...base, t: 1300, data: { chars: 3 } })];
    expect(buildCallView(old, "answer.1.0")?.attempts[0]?.durationMs).toBe(400);
  });

  it("has no time for a call whose events share one instant and carry no latencyMs", () => {
    const same = [flat[0]!, makeEvent(2, "call.completed", { ...base, t: 900, data: { chars: 3 } })];
    const view = buildCallView(same, "answer.1.0");
    expect(view?.attempts[0]?.durationMs).toBeNull();
    expect(view?.metrics.durationMs).toBeNull();
  });

  it("adds up the attempts of a retried call", () => {
    const retried = [
      makeEvent(1, "call.started", { ...base, t: 0, data: { prompt: "p", repair: false } }),
      makeEvent(2, "call.failed", { ...base, t: 0, lvl: "error", data: { message: "x", latencyMs: 200 } }),
      makeEvent(3, "call.retry", { ...base, t: 0, data: { next: 2 } }),
      makeEvent(4, "call.started", { ...base, att: 2, t: 0, data: { prompt: "p", repair: false } }),
      makeEvent(5, "call.completed", { ...base, att: 2, t: 0, data: { chars: 3, latencyMs: 700 } }),
    ];
    expect(buildCallView(retried, "answer.1.0")?.metrics.durationMs).toBe(900);
  });
});
