import { describe, expect, it } from "vitest";
import { runCouncil } from "@/core/engine";
import type { CouncilEvent, ModelCallHooks, ModelClient, ModelRequest } from "@/core/types";
import { ReplayController, type StageControl } from "./controller";

// AGE-202: a Stop in the middle of a run must not leave the Log badge with more errors than events.
// The engine's own events are fed to the controller the way App.tsx feeds a live session.

const config = { question: "Should the main street close at weekends?", agentCount: 3, rounds: 2, seed: 5, hakemProfileId: null } as const;

let wall = 0;
let mono = 0;
const clock = { now: () => 1_700_000_000_000 + (wall += 5), monotonic: () => (mono += 3) };

/** Seat 2 finishes at once; seat 1 has streamed part of its reply; seat 0 is still thinking. The user stops then. */
function stoppedRun(stop: AbortController): Promise<{ events: CouncilEvent[] }> {
  const model: ModelClient = {
    async complete(request: ModelRequest, hooks?: ModelCallHooks) {
      if (request.seat === 2) return { text: "Close the street on weekends." };
      if (request.seat === 1) hooks?.onDelta?.({ text: "Close the " });
      await new Promise<void>((_resolve, reject) => {
        if (stop.signal.aborted) reject(new Error("Cancelled"));
        stop.signal.addEventListener("abort", () => reject(new Error("Cancelled")), { once: true });
      });
      throw new Error("unreachable");
    },
  };
  const run = runCouncil(config, model, { sid: "01JD0000000000000000000AGE", now: clock.now, monotonic: clock.monotonic, signal: stop.signal, deltaIntervalMs: 0, maxRetries: 1 });
  return run.then(
    () => {
      throw new Error("the stopped run should not complete");
    },
    (caught: { events: CouncilEvent[] }) => caught,
  );
}

/** The controller as the app drives it: every event of the run is pushed, the trace filter as the user set it. */
function feed(events: readonly CouncilEvent[], includeTrace: boolean) {
  const stage: StageControl = { push: () => undefined, flush: () => undefined, restore: () => undefined, busy: () => false, setFloor: () => undefined };
  const controller = new ReplayController({ stage, count: 3, rounds: 2, schedule: () => () => undefined });
  controller.startLive();
  controller.setIncludeTrace(includeTrace);
  for (const event of events) controller.pushLive(event);
  const snapshot = controller.getSnapshot();
  const errors = snapshot.steps.filter((event) => event.lvl === "error").length;
  return { total: snapshot.total, errors, steps: snapshot.steps };
}

describe("a stopped run: the Log badge counts errors over the same events as its total", () => {
  it("reproduces a Stop with one seat thinking and one half-written, and keeps errors ≤ events", async () => {
    const stop = new AbortController();
    const pending = stoppedRun(stop);
    await new Promise((resolve) => setTimeout(resolve, 0));
    stop.abort();
    const { events } = await pending;

    const failures = events.filter((event) => event.lvl === "error");
    expect(failures.map((event) => event.type)).toEqual(["call.failed", "call.failed", "session.failed"]);

    for (const includeTrace of [false, true]) {
      const { total, errors, steps } = feed(events, includeTrace);
      expect(errors).toBeLessThanOrEqual(total);
      expect(errors).toBe(steps.filter((event) => event.type === "call.failed" || event.type === "session.failed").length);
    }
    const hidden = feed(events, false);
    expect(hidden.total).toBe(events.filter((event) => event.cls === "core").length);
    expect(hidden.errors).toBe(failures.length);
  });
});
