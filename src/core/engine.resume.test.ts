import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { CouncilError, runCouncil, type RunOptions } from "./engine.ts";
import { createMockModel } from "./mockModel.ts";
import { exportNdjson } from "./redact.ts";
import { parseNdjson, replaySession } from "./replay.ts";
import type { CouncilEvent, EventType, ModelClient, ModelRequest } from "./types.ts";

const goldenPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "golden", "seed1-n3-r2-resumed.ndjson");

const config = { question: "Why is the sky blue?", agentCount: 3, rounds: 2, seed: 1, hakemProfileId: null } as const;

/** Clocks that keep counting across runs, so a resumed log is as deterministic as a plain one. */
function clocks(): RunOptions {
  let wall = 0;
  let mono = 0;
  return { now: () => 1_700_000_000_000 + (wall += 5), monotonic: () => (mono += 3) };
}

function ofType(events: readonly CouncilEvent[], type: EventType): CouncilEvent[] {
  return events.filter((event) => event.type === type);
}

/** The mock model, except that the calls `broken` names throw. Requests are kept. */
function flaky(broken: (request: ModelRequest) => boolean) {
  const inner = createMockModel(1);
  const requests: ModelRequest[] = [];
  const model: ModelClient = {
    async complete(request, hooks) {
      requests.push(request);
      if (broken(request)) throw new Error("HTTP 500: boom");
      return inner.complete(request, hooks);
    },
  };
  return { model, requests };
}

function healthy() {
  return flaky(() => false);
}

async function failed(model: ModelClient, options: RunOptions = {}): Promise<CouncilError> {
  const error = await runCouncil(config, model, options).catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(CouncilError);
  return error as CouncilError;
}

const callOf = (request: ModelRequest) => `${request.phase}.${request.round}.${request.seat}`;

describe("runCouncil resumeFrom", () => {
  it("goes on from the first missing call, with the same sid and a seq that does not break", async () => {
    const broken = flaky((request) => request.phase === "critique" && request.round === 1 && request.seat === 1);
    const stopped = await failed(broken.model, clocks());
    expect(stopped.code).toBe("call_failed");
    const sid = stopped.events[0]!.sid;

    const again = healthy();
    const result = await runCouncil(config, again.model, { ...clocks(), resumeFrom: stopped.events });

    // Only the seats that had no critique are asked again; the answers and the other critiques stay.
    expect(again.requests.map(callOf).sort()).toEqual(
      ["critique.1.1", "revise.2.0", "revise.2.1", "revise.2.2", "critique.2.0", "critique.2.1", "critique.2.2"].sort(),
    );
    expect(result.sid).toBe(sid);
    expect(result.events.every((event) => event.sid === sid)).toBe(true);
    expect(result.events.map((event) => event.seq)).toEqual(result.events.map((_, index) => index + 1));
    // The earlier events are untouched and the resume marker sits right after them.
    expect(result.events.slice(0, stopped.events.length)).toEqual(stopped.events);
    const resumed = result.events[stopped.events.length]!;
    expect(resumed).toMatchObject({ type: "session.resumed", round: 1, phase: "critique", data: { times: 1 } });
    expect(ofType(result.events, "session.created")).toHaveLength(1);
    expect(ofType(result.events, "session.completed")).toHaveLength(1);
    // The clock keeps rising across the stop.
    const lastBefore = stopped.events.at(-1)!.t;
    expect(result.events.slice(stopped.events.length).every((event) => event.t >= lastBefore)).toBe(true);
  });

  it("ends with the same winner and ranking as a run that never stopped", async () => {
    const plain = await runCouncil(config, createMockModel(1), clocks());
    const stopped = await failed(flaky((request) => request.phase === "revise" && request.seat === 2).model, clocks());
    const result = await runCouncil(config, healthy().model, { ...clocks(), resumeFrom: stopped.events });
    expect(result.winnerSeat).toBe(plain.winnerSeat);
    expect(result.ranking).toEqual(plain.ranking);
    expect(result.winnerText).toBe(plain.winnerText);
    const state = replaySession(result.events);
    expect(state.status).toBe("completed");
    expect(state.failure).toBeNull();
    expect(state.rounds[1]!.critiques).toHaveLength(3);
    expect(state.rounds[1]!.revisions).toHaveLength(3);
  });

  it("numbers the attempts of a call on after the ones it already has", async () => {
    const stopped = await failed(flaky((request) => request.phase === "answer" && request.seat === 0).model, {
      ...clocks(),
      maxRetries: 1,
    });
    const before = ofType(stopped.events, "call.started").filter((event) => event.call === "answer.1.0");
    expect(before.map((event) => event.att)).toEqual([1, 2]);
    const result = await runCouncil(config, healthy().model, { ...clocks(), resumeFrom: stopped.events });
    const all = ofType(result.events, "call.started").filter((event) => event.call === "answer.1.0");
    expect(all.map((event) => event.att)).toEqual([1, 2, 3]);
    expect(result.callCount).toBe(ofType(result.events, "call.started").length);
  });

  it("can be resumed again when it fails again", async () => {
    const first = await failed(flaky((request) => request.phase === "critique" && request.seat === 0).model, clocks());
    const second = (await runCouncil(
      config,
      flaky((request) => request.phase === "revise" && request.seat === 1).model,
      { ...clocks(), resumeFrom: first.events },
    ).catch((caught: unknown) => caught)) as CouncilError;
    expect(second.code).toBe("call_failed");
    expect(ofType(second.events, "session.resumed")).toHaveLength(1);
    expect(ofType(second.events, "session.failed")).toHaveLength(2);
    expect(replaySession(second.events).status).toBe("failed");

    const done = await runCouncil(config, healthy().model, { ...clocks(), resumeFrom: second.events });
    expect(ofType(done.events, "session.resumed").map((event) => event.data.times)).toEqual([1, 2]);
    const state = replaySession(done.events);
    expect(state.status).toBe("completed");
    expect(state.failure).toBeNull();
    expect(done.events.map((event) => event.seq)).toEqual(done.events.map((_, index) => index + 1));
  });

  it("goes on from a user's stop, and a second stop can be resumed too", async () => {
    const abort = new AbortController();
    const inner = createMockModel(1);
    const model: ModelClient = {
      async complete(request, hooks) {
        if (request.phase === "revise") abort.abort();
        if (abort.signal.aborted) throw new Error("Cancelled");
        return inner.complete(request, hooks);
      },
    };
    const stopped = await failed(model, { ...clocks(), signal: abort.signal });
    expect(String(stopped.events.at(-1)!.data.message)).toMatch(/failed: Cancelled$/);
    const result = await runCouncil(config, healthy().model, { ...clocks(), resumeFrom: stopped.events });
    expect(replaySession(result.events).status).toBe("completed");
  });

  it("goes on from a log that was cut off with no session.failed (a reload)", async () => {
    const full = await runCouncil(config, createMockModel(1), clocks());
    const cut = full.events.slice(0, full.events.findIndex((event) => event.type === "scores.computed" && event.round === 1) + 1);
    const again = healthy();
    const result = await runCouncil(config, again.model, { ...clocks(), resumeFrom: cut });
    expect(again.requests.map(callOf).sort()).toEqual(
      ["revise.2.0", "revise.2.1", "revise.2.2", "critique.2.0", "critique.2.1", "critique.2.2"].sort(),
    );
    expect(result.winnerSeat).toBe(full.winnerSeat);
    expect(ofType(result.events, "phase.started").filter((event) => event.round === 1)).toHaveLength(3);
    expect(ofType(result.events, "scores.computed")).toHaveLength(2);
  });

  it("asks a seat again whose critique had no valid vote", async () => {
    const full = await runCouncil(config, createMockModel(1), clocks());
    const end = full.events.findIndex((event) => event.type === "phase.completed" && event.phase === "critique" && event.round === 1);
    const cut = full.events.slice(0, end).map((event) =>
      event.type === "critique.submitted" && event.seat === 2 ? { ...event, data: { ...event.data, votes: [] } } : event,
    );
    const again = healthy();
    const result = await runCouncil(config, again.model, { ...clocks(), resumeFrom: cut });
    expect(again.requests.map(callOf).filter((call) => call.endsWith(".1.2") && call.startsWith("critique"))).toEqual(["critique.1.2"]);
    expect(again.requests.map(callOf)).not.toContain("critique.1.0");
    const state = replaySession(result.events);
    expect(state.status).toBe("completed");
    expect(state.rounds[0]!.critiques.filter((item) => item.seat === 2)).toHaveLength(1);
  });

  it("refuses a log that is not this session's or is already done", async () => {
    const done = await runCouncil(config, createMockModel(1), clocks());
    await expect(runCouncil(config, createMockModel(1), { resumeFrom: done.events })).rejects.toMatchObject({
      code: "resume_done",
    });
    const stopped = await failed(flaky((request) => request.phase === "critique").model, clocks());
    await expect(
      runCouncil({ ...config, agentCount: 4 }, createMockModel(1), { resumeFrom: stopped.events }),
    ).rejects.toMatchObject({ code: "resume_mismatch" });
    await expect(runCouncil({ ...config, seed: 2 }, createMockModel(1), { resumeFrom: stopped.events })).rejects.toMatchObject({
      code: "resume_mismatch",
    });
  });
});

describe("golden resumed ndjson", () => {
  it("matches the committed recording of a stopped and resumed session", async () => {
    const shared = clocks();
    const opts = { ...shared, sid: "01JD0000000000000000000GLD" };
    const stopped = await failed(
      flaky((request) => request.phase === "critique" && request.round === 1 && request.seat === 1).model,
      opts,
    );
    const result = await runCouncil(config, healthy().model, { ...shared, resumeFrom: stopped.events });
    const ndjson = exportNdjson(result.events);
    if (process.env.UPDATE_GOLDEN === "1") {
      mkdirSync(path.dirname(goldenPath), { recursive: true });
      writeFileSync(goldenPath, ndjson);
    }
    const committed = readFileSync(goldenPath, "utf8");
    expect(ndjson).toBe(committed);
    const replayed = replaySession(parseNdjson(committed));
    expect(replayed.status).toBe("completed");
    expect(replayed.winnerSeat).toBe(result.winnerSeat);
  });
});
