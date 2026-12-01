import { describe, expect, it } from "vitest";
import { buildResultView } from "@/hall/resultView";
import { makeEvent, sampleEvents } from "@/testing/sampleEvents";
import { autoplays, replayOpening } from "./opening.ts";

const finished = sampleEvents();

describe("where a replay opens", () => {
  it("the sample record opens at the start", () => {
    expect(replayOpening(finished, "demo")).toBe("start");
  });

  it("a finished session opens on its last step, from History or from a file", () => {
    expect(replayOpening(finished, "history")).toBe("end");
    expect(replayOpening(finished, "file")).toBe("end");
  });

  it("a failed session opens on the call that took it down, not on an earlier failure that was retried", () => {
    const base = { call: "answer.1.2", phase: "answer" as const, round: 1, seat: 2, att: 1 };
    const log = [
      makeEvent(1, "session.created"),
      makeEvent(2, "call.started", base),
      makeEvent(3, "call.failed", { ...base, lvl: "error", data: { message: "HTTP 503" } }),
      makeEvent(4, "call.retry", { ...base, data: { next: 2 } }),
      makeEvent(5, "call.started", { ...base, att: 2 }),
      makeEvent(6, "call.failed", { ...base, att: 2, lvl: "error", data: { message: "HTTP 401" } }),
      makeEvent(7, "session.failed", { lvl: "error", data: { message: "answer.1.2 failed: HTTP 401" } }),
    ];
    expect(replayOpening(log, "history")).toEqual({ seq: 6 });
  });

  it("with seats in parallel it opens on the call session.failed names, not on another seat's repaired attempt", () => {
    const seat0 = { call: "answer.1.0", phase: "answer" as const, round: 1, seat: 0, att: 1 };
    const seat1 = { call: "answer.1.1", phase: "answer" as const, round: 1, seat: 1, att: 1 };
    const log = [
      makeEvent(1, "session.created"),
      makeEvent(2, "call.started", seat0),
      makeEvent(3, "call.started", seat1),
      makeEvent(4, "call.failed", { ...seat0, lvl: "error", data: { message: "HTTP 401" } }),
      makeEvent(5, "call.failed", { ...seat1, lvl: "error", data: { message: "HTTP 503" } }),
      makeEvent(6, "call.retry", { ...seat1, data: { next: 2 } }),
      makeEvent(7, "session.failed", { lvl: "error", data: { message: "answer.1.0 failed: HTTP 401" } }),
    ];
    expect(replayOpening(log, "history")).toEqual({ seq: 4 });
  });

  it("the replay opens on the call the result screen names, last attempt and message included (AGE-182)", () => {
    const base = { call: "answer.1.2", phase: "answer" as const, round: 1, seat: 2, att: 1 };
    const log = [
      makeEvent(1, "session.created"),
      makeEvent(2, "call.started", base),
      makeEvent(3, "call.failed", { ...base, lvl: "error", data: { message: "HTTP 503" } }),
      makeEvent(4, "call.retry", { ...base, data: { next: 2 } }),
      makeEvent(5, "call.started", { ...base, att: 2 }),
      makeEvent(6, "call.failed", { ...base, att: 2, lvl: "error", data: { message: "HTTP 401" } }),
      makeEvent(7, "session.failed", { lvl: "error", data: { message: "answer.1.2 failed: HTTP 401" } }),
    ];
    const view = buildResultView(log);
    expect(replayOpening(log, "history")).toEqual({ seq: 6 });
    expect(view.failedCall).toMatchObject({ call: "answer.1.2", seat: 2, message: "HTTP 401" });
  });

  it("falls back to the last failed call when session.failed names none", () => {
    const base = { call: "answer.1.2", phase: "answer" as const, round: 1, seat: 2, att: 1 };
    const log = [
      makeEvent(1, "session.created"),
      makeEvent(2, "call.failed", { ...base, lvl: "error", data: { message: "x" } }),
      makeEvent(3, "session.failed", { lvl: "error", data: { message: "boom" } }),
    ];
    expect(replayOpening(log, "history")).toEqual({ seq: 2 });
  });

  it("a session that failed with no failed call opens on its last step", () => {
    const log = [makeEvent(1, "session.created"), makeEvent(2, "session.failed", { lvl: "error", data: { message: "boom" } })];
    expect(replayOpening(log, "history")).toBe("end");
  });

  it("a session the user stopped opens on its last step like a finished one", () => {
    const base = { call: "answer.1.2", phase: "answer" as const, round: 1, seat: 2, att: 1 };
    const log = [
      makeEvent(1, "session.created"),
      makeEvent(2, "call.started", base),
      makeEvent(3, "call.failed", { ...base, lvl: "error", data: { message: "Cancelled" } }),
      makeEvent(4, "session.failed", { lvl: "error", data: { message: "answer.1.2 failed: Cancelled" } }),
    ];
    expect(replayOpening(log, "history")).toBe("end");
  });

  it("only the sample record plays by itself", () => {
    expect(autoplays("demo")).toBe(true);
    expect(autoplays("history")).toBe(false);
    expect(autoplays("file")).toBe(false);
  });
});
