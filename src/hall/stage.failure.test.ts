import { describe, expect, it } from "vitest";
import { runCouncil } from "@/core/engine";
import { createMockModel } from "@/core/mockModel";
import type { CouncilEvent, LiveEvent } from "@/core/types";
import { finishedSeats, failedSeats } from "@/stage/liveView";
import { initialStage, reduceAll, reduceStage, type StageState } from "./stage";

/** A recorded run of three seats, written by hand: only the fields the hall reads. */
function ev(type: LiveEvent["type"], patch: Partial<LiveEvent> = {}): LiveEvent {
  return {
    v: 1,
    sid: "s-age216",
    ts: 1_000,
    t: 0,
    type,
    cls: "core",
    lvl: "info",
    round: 1,
    phase: "answer",
    seat: null,
    call: null,
    att: null,
    data: {},
    ...patch,
  } as LiveEvent;
}

const started = (seat: number, ts = 1_000) => ev("call.started", { seat, call: `answer.1.${seat}`, att: 1, ts });
const submitted = (seat: number, ts: number) =>
  ev("answer.submitted", { seat, call: `answer.1.${seat}`, att: 1, ts, data: { text: `Answer ${seat}` } });
const failed = (seat: number, message: string, ts = 1_000) =>
  ev("call.failed", { seat, call: `answer.1.${seat}`, att: 1, lvl: "error", ts, data: { class: "error", message, latencyMs: 40 } });
const retry = (seat: number, next: number, ts = 1_000) => ev("call.retry", { seat, call: `answer.1.${seat}`, att: next - 1, lvl: "warn", ts, data: { next } });

const open = [ev("session.created", { phase: null, round: null, data: { config: { agentCount: 3, rounds: 2 } } }), ev("phase.started", { phase: "answer", round: 1, data: {}, ts: 1_000 }), started(0), started(1), started(2)];

function run(events: readonly LiveEvent[], count = 3): StageState {
  return events.reduce(reduceStage, initialStage(count, 2));
}

describe("a failed seat in the hall (ui-ux-v4 §4.1, WP1)", () => {
  it("is marked at the first failed call, named, and is never counted as done", () => {
    const failing = "answer.1.2 failed: HTTP 400: model_not_found";
    const state = run([...open, failed(2, failing, 2_000)]);
    const seat = state.seats[2]!;
    expect(seat.failed).toBe(true);
    expect(seat.status).toBe("failed");
    expect(seat.failure).toEqual({ kind: "model_not_found", status: 400, call: "answer.1.2" });
    expect(state.notes.at(-1)).toMatchObject({ kind: "seatError", seat: 2, failure: { kind: "model_not_found", status: 400 } });
    expect(finishedSeats(state)).toBe(0);
    expect(failedSeats(state)).toBe(1);
  });

  it("keeps a failed seat out of the done count in the recorded sequence, while the others finish", () => {
    const events = [...open, failed(2, "answer.1.2 failed: HTTP 400: model_not_found", 2_000), submitted(0, 3_000), submitted(1, 4_000)];
    const counts = events.map((_, index) => {
      const state = run(events.slice(0, index + 1));
      return [finishedSeats(state), failedSeats(state)];
    });
    expect(counts.at(-3)).toEqual([0, 1]);
    expect(counts.at(-2)).toEqual([1, 1]);
    expect(counts.at(-1)).toEqual([2, 1]);
    expect(run(events).seats[2]!.status).toBe("failed");
  });

  it("keeps its reason through a retry, and clears it once the seat's answer lands", () => {
    const retrying = run([...open, failed(2, "answer.1.2 failed: HTTP 503: upstream unavailable", 2_000), retry(2, 2, 2_000)]);
    const seat = retrying.seats[2]!;
    expect(seat.failed).toBe(false);
    expect(seat.retry).toBe(2);
    expect(seat.failure).toEqual({ kind: "provider_error", status: 503, call: "answer.1.2" });
    expect(failedSeats(retrying)).toBe(0);

    const answered = run([
      ...open,
      failed(2, "answer.1.2 failed: HTTP 503: upstream unavailable", 2_000),
      retry(2, 2, 2_000),
      ev("call.started", { seat: 2, call: "answer.1.2", att: 2, ts: 2_100 }),
      submitted(2, 3_000),
    ]);
    expect(answered.seats[2]).toMatchObject({ status: "done", failed: false, failure: null, retry: null });
    expect(finishedSeats(answered)).toBe(1);
  });

  it("a user's stop is not an error: nothing is named and the seat keeps no failure", () => {
    const state = run([...open, failed(0, "Cancelled", 2_000)]);
    expect(state.seats[0]!.failure).toBeNull();
    expect(state.notes.some((note) => note.kind === "seatError")).toBe(false);
  });

  it("names the seat the others wait for from the moment the last of them finished", () => {
    const waiting = run([...open, submitted(0, 2_000), submitted(1, 9_000)]);
    expect(waiting.slow).toEqual({ seat: 2, since: 9_000, epoch: "1:answer" });

    // Two open seats: nobody is alone yet.
    expect(run([...open, submitted(0, 2_000)]).slow).toBeNull();

    // The lone seat fails: there is no one left to wait for.
    expect(run([...open, submitted(0, 2_000), submitted(1, 9_000), failed(2, "answer.1.2 failed: HTTP 404: no", 9_500)]).slow).toBeNull();
  });

  it("keeps the moment of the wait while the same seat stays alone, and resets it in the next phase", () => {
    const first = run([...open, submitted(0, 2_000), submitted(1, 9_000)]);
    const later = run([...open, submitted(0, 2_000), submitted(1, 9_000), retry(2, 2, 12_000)]);
    expect(later.slow?.since).toBe(first.slow?.since);

    const reading = run([
      ...open,
      submitted(0, 2_000),
      submitted(1, 9_000),
      submitted(2, 10_000),
      ev("phase.started", { phase: "critique", round: 1, data: { labels: [] }, ts: 11_000 }),
    ]);
    expect(reading.slow).toBeNull();
  });

  it("never counts the failed seat as done at any step of an engine-recorded run", async () => {
    const result = await runCouncil(
      { question: "Pick one.", agentCount: 3, rounds: 2, seed: 5, hakemProfileId: null },
      {
        async complete(request, options) {
          if (request.seat === 2) throw new Error("HTTP 404: The model `evren/does-not-exist` does not exist");
          return createMockModel(5).complete(request, options);
        },
      },
    ).catch((failure: { events: CouncilEvent[] }) => failure);
    const events = (result as unknown as { events: CouncilEvent[] }).events;
    let state = initialStage(3, 2);
    let named = false;
    for (const event of events) {
      state = reduceStage(state, event);
      const seat = state.seats[2]!;
      expect(seat.status === "done" && !seat.failed).toBe(false);
      expect(finishedSeats(state)).toBeLessThanOrEqual(2);
      if (seat.failed) {
        expect(failedSeats(state)).toBe(1);
        expect(seat.failure?.kind).toBe("model_not_found");
        named = true;
      }
    }
    expect(named).toBe(true);
    expect(state.notes.filter((note) => note.kind === "seatError").every((note) => note.seat === 2)).toBe(true);
  });

  it("reduces a whole recorded run the same way it did before the failure was named", () => {
    const state = reduceAll([...open, submitted(0, 2_000), submitted(1, 3_000), failed(2, "answer.1.2 failed: HTTP 400: model_not_found", 4_000)], 3);
    expect(state.seats.map((seat) => seat.status)).toEqual(["done", "done", "failed"]);
  });
});
