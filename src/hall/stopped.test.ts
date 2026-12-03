import { describe, expect, it } from "vitest";
import { makeEvent } from "@/testing/sampleEvents";
import { answerProgress, isCancelledCallMessage, isStoppedMessage, wasStopped } from "./stopped.ts";

describe("a stopped session is told from the events, not from storage", () => {
  it("knows the engine's cancelled message and nothing else", () => {
    expect(isStoppedMessage("answer.1.0 failed: Cancelled")).toBe(true);
    expect(isStoppedMessage("answer.1.0 failed: cancelled.")).toBe(true);
    expect(isStoppedMessage("critique.1.2 failed: Aborted")).toBe(true);
    expect(isStoppedMessage("answer.1.0 failed: HTTP 401")).toBe(false);
    expect(isStoppedMessage("answer.1.0 failed: HTTP 499: Cancelled")).toBe(false);
    expect(isStoppedMessage("Cancelled the plan, then timed out")).toBe(false);
    expect(isStoppedMessage(null)).toBe(false);
    expect(isStoppedMessage(undefined)).toBe(false);
  });

  it("reads the last session.failed of the log", () => {
    const failed = (message: string) => makeEvent(5, "session.failed", { data: { message } });
    expect(wasStopped([makeEvent(1, "session.created"), failed("answer.1.0 failed: Cancelled")])).toBe(true);
    expect(wasStopped([makeEvent(1, "session.created"), failed("answer.1.0 failed: Rate limited")])).toBe(false);
    expect(wasStopped([makeEvent(1, "session.created")])).toBe(false);
    expect(wasStopped([])).toBe(false);
  });

  it("is no longer stopped once the session was resumed", () => {
    const stop = makeEvent(5, "session.failed", { data: { message: "answer.1.0 failed: Cancelled" } });
    const resumed = makeEvent(6, "session.resumed");
    expect(wasStopped([makeEvent(1, "session.created"), stop, resumed])).toBe(false);
    expect(wasStopped([makeEvent(1, "session.created"), stop, resumed, makeEvent(7, "session.completed")])).toBe(false);
    // Stopped again after the resume: the latest stop counts.
    const again = makeEvent(8, "session.failed", { data: { message: "revise.2.0 failed: Cancelled" } });
    expect(wasStopped([makeEvent(1, "session.created"), stop, resumed, again])).toBe(true);
    const failedAgain = makeEvent(8, "session.failed", { data: { message: "revise.2.0 failed: HTTP 500" } });
    expect(wasStopped([makeEvent(1, "session.created"), stop, resumed, failedAgain])).toBe(false);
  });

  it("counts the seats that finished an answer, of the seats the session had", () => {
    const events = [
      makeEvent(1, "session.created", { data: { config: { agentCount: 6 } } }),
      makeEvent(2, "answer.submitted", { seat: 0, data: { text: "a" } }),
      makeEvent(3, "answer.submitted", { seat: 2, data: { text: "c" } }),
      makeEvent(4, "answer.submitted", { seat: 2, data: { text: "c again" } }),
      makeEvent(5, "answer.submitted", { seat: 4, data: { text: "e" } }),
    ];
    expect(answerProgress(events)).toEqual({ done: 3, total: 6 });
    expect(answerProgress([])).toEqual({ done: 0, total: 0 });
  });
});

describe("isCancelledCallMessage: one call the stop cut short", () => {
  it("is the provider's own Cancelled, and nothing that only mentions it", () => {
    expect(isCancelledCallMessage("Cancelled")).toBe(true);
    expect(isCancelledCallMessage("aborted")).toBe(true);
    expect(isCancelledCallMessage("HTTP 499: Cancelled")).toBe(false);
    expect(isCancelledCallMessage("HTTP 503")).toBe(false);
    expect(isCancelledCallMessage(null)).toBe(false);
  });
});
