import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CouncilError, isRetryable, MAX_RETRY_WAIT_MS, runCouncil, type RunOptions } from "./engine.ts";
import { createMockModel } from "./mockModel.ts";
import { exportNdjson, redactEvent } from "./redact.ts";
import { parseNdjson, replaySession } from "./replay.ts";
import type {
  CouncilConfig,
  CouncilEvent,
  CritiqueDecision,
  EventType,
  ModelClient,
  ModelRequest,
  ModelResponse,
} from "./types.ts";

const root = path.dirname(fileURLToPath(import.meta.url));
const goldenPath = path.join(root, "golden", "seed1-n3-r2.ndjson");

const base = {
  question: "Why is the sky blue?",
  agentCount: 3,
  rounds: 2,
  seed: 1,
  hakemProfileId: null,
} as const;

/** Fresh injected sid and clocks. The same options give the same log, byte for byte. */
function det(): RunOptions {
  let wall = 0;
  let mono = 0;
  return {
    sid: "01JD0000000000000000000GLD",
    now: () => 1_700_000_000_000 + (wall += 5),
    monotonic: () => (mono += 3),
  };
}

type Override = (
  request: ModelRequest,
  fallback: ModelClient,
) => Promise<ModelResponse | undefined> | ModelResponse | undefined;

/** The mock model, plus a request log and an optional per-request override. */
function recording(seed: number, override?: Override) {
  const fallback = createMockModel(seed);
  const requests: ModelRequest[] = [];
  const model: ModelClient = {
    async complete(request) {
      requests.push(request);
      const custom = await override?.(request, fallback);
      return custom === undefined ? fallback.complete(request) : custom;
    },
  };
  return { model, requests };
}

function ofType(events: readonly CouncilEvent[], type: EventType): CouncilEvent[] {
  return events.filter((event) => event.type === type);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const LONG = `${"word ".repeat(600)} 2024`;

/** Long answers so the winner crosses the referee threshold. The referee is scripted. */
function refereeModel(referee: (request: ModelRequest) => string | Promise<string>) {
  return recording(1, async (request, fallback) => {
    if (request.phase === "answer") return { text: LONG };
    if (request.phase === "referee") return { text: await referee(request) };
    return fallback.complete(request);
  });
}

describe("config bounds", () => {
  it("accepts N from 2 to 6 and rejects the rest", async () => {
    for (const agentCount of [1, 7, 0, -3, 2.5]) {
      await expect(
        runCouncil({ ...base, agentCount }, createMockModel(1)),
      ).rejects.toMatchObject({ code: "agent_count" });
    }
    for (const agentCount of [2, 6]) {
      const result = await runCouncil({ ...base, agentCount }, createMockModel(1));
      expect(result.callCount).toBe(2 * agentCount * 2);
    }
  });

  it("accepts R from 2 to 4 and rejects the rest", async () => {
    for (const rounds of [1, 5, 0, 3.5]) {
      await expect(runCouncil({ ...base, rounds }, createMockModel(1))).rejects.toMatchObject({
        code: "rounds",
      });
    }
    for (const rounds of [2, 4]) {
      const result = await runCouncil({ ...base, rounds }, createMockModel(1));
      expect(result.callCount).toBe(2 * 3 * rounds);
    }
  });

  it("defaults to N=3 and R=2", async () => {
    const config: CouncilConfig = { question: "Q?", seed: 3, hakemProfileId: null };
    const result = await runCouncil(config, createMockModel(3));
    expect(result.callCount).toBe(2 * 3 * 2);
    const created = ofType(result.events, "session.created")[0];
    expect(created?.data.config).toMatchObject({ agentCount: 3, rounds: 2 });
  });

  it("rejects a bad seed, question, referee field or summary limit before any call", async () => {
    const { model, requests } = recording(1);
    await expect(runCouncil({ ...base, seed: 1.5 }, model)).rejects.toMatchObject({
      code: "seed",
    });
    await expect(runCouncil({ ...base, question: "  " }, model)).rejects.toMatchObject({
      code: "question",
    });
    await expect(runCouncil({ ...base, summarizeOverChars: 0 }, model)).rejects.toMatchObject({
      code: "summary_limit",
    });
    expect(requests).toHaveLength(0);
  });
});

describe("protocol", () => {
  it("runs the calls of one phase in parallel, and phases one after another", async () => {
    const trail: string[] = [];
    const waiting = new Map<string, { count: number; open: () => void; gate: Promise<void> }>();
    const gateFor = (key: string, size: number) => {
      let entry = waiting.get(key);
      if (!entry) {
        let open = () => {};
        const gate = new Promise<void>((resolve) => {
          open = resolve;
        });
        entry = { count: 0, open, gate };
        waiting.set(key, entry);
      }
      entry.count += 1;
      if (entry.count === size) entry.open();
      return entry.gate;
    };
    const fallback = createMockModel(1);
    const model: ModelClient = {
      async complete(request) {
        const key = `${request.phase}.${request.round}`;
        trail.push(`start ${key}`);
        // Sequential calls would never reach N waiters and time out here.
        await Promise.race([
          gateFor(key, 4),
          sleep(1000).then(() => {
            throw new Error(`${key} did not run in parallel`);
          }),
        ]);
        trail.push(`end ${key}`);
        return fallback.complete(request);
      },
    };
    const result = await runCouncil({ ...base, agentCount: 4, rounds: 3 }, model);
    expect(result.callCount).toBe(2 * 4 * 3);
    for (const key of ["answer.1", "critique.1", "revise.2", "critique.2", "revise.3", "critique.3"]) {
      const starts = trail.flatMap((line, index) => (line === `start ${key}` ? [index] : []));
      const ends = trail.flatMap((line, index) => (line === `end ${key}` ? [index] : []));
      expect(starts).toHaveLength(4);
      expect(Math.max(...starts)).toBeLessThan(Math.min(...ends));
    }
    expect(trail.lastIndexOf("end answer.1")).toBeLessThan(trail.indexOf("start critique.1"));
    expect(trail.lastIndexOf("end critique.1")).toBeLessThan(trail.indexOf("start revise.2"));
  });

  it("gives the same log whichever call finishes first", async () => {
    const delayed = (order: (seat: number) => number) =>
      recording(1, async (request, fallback) => {
        if (typeof request.seat === "number") await sleep(order(request.seat) * 4);
        return fallback.complete(request);
      }).model;
    // latencyMs, ts and t are measured: they say when each call really finished, so they are the
    // fields that may differ between orders. Everything else, including the order, may not.
    const timeless = (events: readonly CouncilEvent[]) =>
      events.map((event) => {
        const { ts: _ts, t: _t, ...rest } = event;
        if (!("latencyMs" in event.data)) return rest;
        const { latencyMs: _latency, ...data } = event.data;
        return { ...rest, data };
      });
    const forward = await runCouncil(base, delayed((seat) => seat), det());
    const backward = await runCouncil(base, delayed((seat) => 3 - seat), det());
    expect(timeless(backward.events)).toEqual(timeless(forward.events));
    expect(backward.winnerSeat).toBe(forward.winnerSeat);
  });

  it("hides seat numbers and personas from every prompt and keeps labels anonymous", async () => {
    const { model, requests } = recording(2);
    const result = await runCouncil({ ...base, agentCount: 4, rounds: 3, seed: 2 }, model);
    const writers = requests.filter((request) => request.phase !== "referee");
    expect(writers).toHaveLength(2 * 4 * 3);
    for (const request of writers) {
      expect(request.prompt).not.toMatch(/\bseat\b|\bpersona\b|\bagent \d|\bcouncillor\b/i);
    }
    const scoring = ofType(result.events, "phase.started").filter(
      (event) => event.phase === "critique",
    );
    expect(scoring).toHaveLength(3);
    for (const event of scoring) {
      const labels = (event.data.labels as Array<{ seat: number; label: string }>).map(
        (row) => row.label,
      );
      expect([...labels].sort()).toEqual(["A", "B", "C", "D"]);
    }
    for (const request of requests.filter((item) => item.phase === "critique")) {
      const shown = [...request.prompt.matchAll(/^Label ([A-F]):$/gm)].map((match) => match[1]);
      expect(shown).toHaveLength(3);
      expect(shown).not.toContain(request.ownLabel);
      expect(new Set(shown).size).toBe(3);
    }
  });

  it("never lets a seat score its own answer", async () => {
    const { model } = recording(1, (request) => {
      if (request.phase !== "critique") return undefined;
      const labels = [request.ownLabel ?? "A", ...(request.targets ?? []).map((t) => t.label)];
      const scores = labels.map((targetLabel) => ({ targetLabel, score: 10, issue: "mine" }));
      return { text: "", scores };
    });
    const result = await runCouncil(base, model);
    const submitted = ofType(result.events, "critique.submitted");
    expect(submitted).toHaveLength(2 * 3);
    for (const event of submitted) {
      const votes = event.data.votes as Array<{ targetLabel: string }>;
      expect(votes).toHaveLength(2);
      expect(votes.map((vote) => vote.targetLabel)).not.toContain(event.data.voterLabel);
    }
    for (const event of ofType(result.events, "scores.computed")) {
      expect(event.data.voteCount).toBe(3 * 2);
    }
    // Every target has a valid vote: the self row is dropped and noted, with no repair call.
    expect(ofType(result.events, "parse.repair")).toHaveLength(0);
    expect(ofType(result.events, "parse.failed").filter((event) => event.phase === "critique")).toHaveLength(0);
    const dropped = ofType(result.events, "parse.succeeded")
      .filter((event) => event.phase === "critique")
      .flatMap((event) => (event.data.dropped as string[] | undefined) ?? []);
    expect(dropped.some((issue) => issue.startsWith("self:"))).toBe(true);
  });

  it("does not pay a repair call when only self or extra rows are wrong", async () => {
    const { model, requests } = recording(1, (request) => {
      if (request.phase !== "critique") return undefined;
      const rows = (request.targets ?? []).map((t) => ({ targetLabel: t.label, score: 6, issue: "ok" }));
      return {
        text: "",
        scores: [
          ...rows,
          { targetLabel: request.ownLabel ?? "A", score: 9, issue: "me" },
          { targetLabel: "Z", score: 5, issue: "nobody" },
          ...rows.slice(0, 1),
        ],
      };
    });
    const result = await runCouncil(base, model);
    expect(requests.filter((item) => item.phase === "critique" && item.repair === true)).toHaveLength(0);
    expect(ofType(result.events, "parse.repair")).toHaveLength(0);
    const critiqueParse = ofType(result.events, "parse.succeeded").filter(
      (event) => event.phase === "critique",
    );
    expect(critiqueParse).toHaveLength(2 * 3);
    expect(ofType(result.events, "parse.failed").filter((event) => event.phase === "critique")).toHaveLength(0);
    for (const event of ofType(result.events, "critique.submitted")) {
      expect(event.data.votes as unknown[]).toHaveLength(2);
    }
  });

  it("still repairs once when a target label has no valid vote", async () => {
    const { model, requests } = recording(1, (request) => {
      if (request.phase !== "critique") return undefined;
      const targets = request.targets ?? [];
      const keep = request.repair === true ? targets : targets.slice(0, 1);
      return {
        text: "",
        scores: keep.map((t) => ({ targetLabel: t.label, score: 6, issue: "ok" })),
      };
    });
    const result = await runCouncil(base, model);
    expect(requests.filter((item) => item.phase === "critique" && item.repair === true)).toHaveLength(2 * 3);
    expect(ofType(result.events, "parse.repair").filter((event) => event.phase === "critique")).toHaveLength(2 * 3);
    expect(ofType(result.events, "parse.failed").filter((event) => event.phase === "critique" && event.att === 2)).toHaveLength(0);
  });

  it("ranks by median, then Borda, then seat", async () => {
    // Everyone gives everyone 7: medians tie, Borda ties, the lowest seat wins.
    const flat = recording(1, (request) => {
      if (request.phase !== "critique") return undefined;
      return {
        text: "",
        scores: (request.targets ?? []).map((t) => ({ targetLabel: t.label, score: 7, issue: "ok" })),
      };
    });
    const tied = await runCouncil(base, flat.model);
    expect(tied.ranking.map((row) => row.seat)).toEqual([0, 1, 2]);
    expect(tied.winnerSeat).toBe(0);

    // Four seats. Seat 3 gets 10, 10, 1 (median 10, mean 7); seat 1 gets 8, 8, 8.
    // A mean would crown seat 1; the median must crown seat 3.
    const skew = recording(1, (request) => {
      if (request.phase !== "critique") return undefined;
      const voter = request.seat as number;
      return {
        text: "",
        scores: (request.targets ?? []).map((t) => ({
          targetLabel: t.label,
          score: t.seat === 3 ? (voter === 2 ? 1 : 10) : t.seat === 1 ? 8 : 2,
          issue: "x",
        })),
      };
    });
    const result = await runCouncil({ ...base, agentCount: 4 }, skew.model);
    expect(result.winnerSeat).toBe(3);
    const table = ofType(result.events, "scores.computed").at(-1)?.data.table as Array<{
      seat: number;
      median: number;
    }>;
    expect(table.map((row) => row.seat)).toEqual([3, 1, 0, 2]);
    expect(table[0]?.median).toBe(10);
    expect(table[1]?.median).toBe(8);
  });

  it("asks for accept, partial or reject plus a reason on every critique", async () => {
    const { model, requests } = recording(1);
    const result = await runCouncil({ ...base, agentCount: 4, rounds: 3 }, model);
    const revisions = ofType(result.events, "revision.submitted");
    expect(revisions).toHaveLength(4 * 2);
    for (const request of requests.filter((item) => item.phase === "revise")) {
      expect(request.critiques).toHaveLength(3);
    }
    for (const event of revisions) {
      const decisions = event.data.decisions as Array<{
        targetLabel: string;
        verdict: string;
        reason: string;
      }>;
      expect(decisions).toHaveLength(3);
      for (const decision of decisions) {
        expect(["accept", "partial", "reject"]).toContain(decision.verdict);
        expect(decision.reason.trim().length).toBeGreaterThan(0);
      }
      expect(typeof event.data.text).toBe("string");
      expect(event.data.diffRatio).toBeGreaterThan(0);
    }
  });

  it("repairs a revision that skips a critique, once", async () => {
    const { model, requests } = recording(1, async (request, fallback) => {
      if (request.phase !== "revise" || request.seat !== 0 || request.repair) return undefined;
      const full = await fallback.complete(request);
      const [first, second] = full.decisions as [CritiqueDecision, CritiqueDecision];
      return { text: full.text, decisions: [first, { ...second, reason: " " }] };
    });
    const result = await runCouncil(base, model);
    const events = result.events;
    expect(result.callCount).toBe(2 * 3 * 2 + 1);
    const repairs = requests.filter((request) => request.repair === true);
    expect(repairs).toHaveLength(1);
    expect(repairs[0]?.repairReason).toContain("missing_decision:");
    expect(repairs[0]?.prompt).toContain("missing decisions");

    const failed = ofType(events, "parse.failed").find((event) => event.phase === "revise");
    expect(failed?.lvl).toBe("warn");
    expect(failed?.data.issues).toHaveLength(1);
    const completedFirst = events.find((event) => event.seq === failed?.parent);
    expect(completedFirst).toMatchObject({ type: "call.completed", call: "revise.2.0", att: 1 });
    const repair = ofType(events, "parse.repair")[0];
    expect(repair).toMatchObject({ call: "revise.2.0", att: 2, parent: failed?.seq });
    const retried = events.filter((event) => event.call === "revise.2.0" && event.att === 2);
    expect(retried.map((event) => event.type)).toEqual([
      "parse.repair",
      "call.started",
      "call.completed",
      "parse.succeeded",
      "revision.submitted",
    ]);
    const revision = ofType(events, "revision.submitted").find((event) => event.seat === 0);
    expect(revision?.data.decisions).toHaveLength(2);
    expect(ofType(events, "parse.failed").filter((event) => event.phase === "revise")).toHaveLength(1);
  });

  it("keeps the first revised text when the repair comes back without one", async () => {
    const { model } = recording(1, async (request, fallback) => {
      if (request.phase !== "revise" || request.seat !== 0) return undefined;
      const full = await fallback.complete(request);
      if (request.repair) return { text: " ", decisions: full.decisions ?? [] };
      return { text: "first draft", decisions: [] };
    });
    const result = await runCouncil(base, model);
    const revision = ofType(result.events, "revision.submitted").find((event) => event.seat === 0);
    expect(revision?.data.text).toBe("first draft");
    expect(revision?.data.decisions).toHaveLength(2);
  });

  it("fails the session when a repair still leaves a critique undecided", async () => {
    const { model } = recording(1, (request) => {
      if (request.phase !== "revise" || request.seat !== 1) return undefined;
      return { text: "revised", decisions: [] };
    });
    const error = await runCouncil(base, model).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(CouncilError);
    const failure = error as CouncilError;
    expect(failure.code).toBe("missing_decisions");
    const types = failure.events.map((event) => event.type);
    expect(types.at(-1)).toBe("session.failed");
    expect(types).toContain("parse.repair");
    expect(types).not.toContain("session.completed");
    expect(replaySession(failure.events).failure?.code).toBe("missing_decisions");
  });

  it.each([
    [2, 2],
    [3, 2],
    [4, 3],
    [6, 4],
  ])("ends every round with scoring and uses 2·N·R calls (N=%i, R=%i)", async (agentCount, rounds) => {
    const { model, requests } = recording(5);
    const result = await runCouncil({ ...base, agentCount, rounds, seed: 5 }, model);
    expect(result.callCount).toBe(2 * agentCount * rounds);
    expect(requests).toHaveLength(2 * agentCount * rounds);
    expect(requests.filter((request) => request.phase === "critique")).toHaveLength(agentCount * rounds);
    expect(requests.filter((request) => request.phase === "answer")).toHaveLength(agentCount);
    expect(requests.filter((request) => request.phase === "revise")).toHaveLength(
      agentCount * (rounds - 1),
    );
    const phases = result.events.filter((event) => event.type === "phase.started");
    for (let round = 1; round <= rounds; round += 1) {
      expect(
        phases.filter((event) => event.round === round).map((event) => event.phase),
      ).toEqual([round === 1 ? "answer" : "revise", "critique", "score"]);
    }
    expect(ofType(result.events, "scores.computed").map((event) => event.data.round)).toEqual(
      Array.from({ length: rounds }, (_, index) => index + 1),
    );
    const ends = result.events.filter((event) => event.type === "phase.completed");
    expect(ends.at(-1)).toMatchObject({ round: rounds, phase: "score" });
    const kinds = result.events.map((event) => event.type);
    expect(kinds.indexOf("ranking.final")).toBeGreaterThan(kinds.lastIndexOf("scores.computed"));
  });

  it("drops unknown labels and non-finite scores but keeps clamped ones", async () => {
    const { model } = recording(1, (request) => {
      if (request.phase !== "critique") return undefined;
      const [first, second] = request.targets ?? [];
      return {
        text: "",
        scores: [
          { targetLabel: "Z", score: 9, issue: "unknown" },
          { targetLabel: first?.label ?? "A", score: Number.NaN, issue: "bad" },
          { targetLabel: second?.label ?? "B", score: 0, issue: "" },
          { targetLabel: second?.label ?? "B", score: 9, issue: "twice" },
        ],
      };
    });
    const result = await runCouncil(base, model);
    const issues = ofType(result.events, "parse.failed").flatMap(
      (event) => event.data.issues as string[],
    );
    expect(issues.some((issue) => issue.startsWith("unknown_label:"))).toBe(true);
    expect(issues.some((issue) => issue.startsWith("bad_score:"))).toBe(true);
    expect(issues.some((issue) => issue.startsWith("duplicate:"))).toBe(true);
    expect(issues.some((issue) => issue.startsWith("missing_score:"))).toBe(true);
    for (const event of ofType(result.events, "scores.computed")) {
      expect(event.data.voteCount).toBe(3);
    }
    const votes = ofType(result.events, "critique.submitted")[0]?.data.votes as Array<{
      score: number;
      issue: string;
    }>;
    expect(votes).toEqual([expect.objectContaining({ score: 1, issue: "" })]);
  });

  it("repairs an invalid critique once and keeps the valid votes of the first reply", async () => {
    const { model, requests } = recording(1, async (request, fallback) => {
      if (request.phase !== "critique" || request.round !== 1 || request.seat !== 0) return undefined;
      const reply = await fallback.complete(request);
      const scores = reply.scores ?? [];
      // First reply: one good vote, one garbage. The repair gives the missing one.
      return request.repair ? { text: "", scores: scores.slice(1) } : { text: "", scores: [scores[0]!, { ...scores[1]!, score: Number.NaN }] };
    });
    const result = await runCouncil(base, model, det());
    const repairs = requests.filter((request) => request.phase === "critique" && request.repair === true);
    expect(repairs).toHaveLength(1);
    expect(repairs[0]?.repairReason).toContain("bad_score:");
    expect(result.callCount).toBe(2 * 3 * 2 + 1);
    const call = result.events.filter((event) => event.call === "critique.1.0");
    expect(call.map((event) => event.type)).toEqual([
      "call.started",
      "call.completed",
      "parse.failed",
      "parse.repair",
      "call.started",
      "call.completed",
      "parse.succeeded",
      "critique.submitted",
    ]);
    expect(call.at(-1)?.data.votes).toHaveLength(2);
    expect(ofType(result.events, "scores.computed")[0]?.data.voteCount).toBe(6);
  });

  it("fails with no_quorum instead of ranking by seat when every vote is invalid", async () => {
    const { model } = recording(1, (request) =>
      request.phase === "critique" ? { text: "not json at all" } : undefined,
    );
    const failure = await runCouncil(base, model, det()).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(CouncilError);
    expect((failure as CouncilError).code).toBe("no_quorum");
    const events = (failure as CouncilError).events;
    expect(ofType(events, "parse.repair")).toHaveLength(3);
    expect(ofType(events, "scores.computed")).toHaveLength(0);
    expect(ofType(events, "ranking.final")).toHaveLength(0);
    expect(ofType(events, "session.failed")[0]?.data.code).toBe("no_quorum");
  });

  it("fails with no_quorum when only one seat gives valid scores", async () => {
    const { model } = recording(1, (request) =>
      request.phase === "critique" && request.seat !== 0 ? { text: "[]" } : undefined,
    );
    await expect(runCouncil(base, model, det())).rejects.toMatchObject({ code: "no_quorum" });
  });

  it("goes on with a partial vote set when quorum holds after the repair", async () => {
    const { model } = recording(1, (request) =>
      request.phase === "critique" && request.seat === 2 ? { text: "[]" } : undefined,
    );
    const result = await runCouncil(base, model, det());
    for (const event of ofType(result.events, "scores.computed")) expect(event.data.voteCount).toBe(4);
  });

  it("logs latencyMs on every completed and failed call", async () => {
    let failOnce = true;
    const { model } = recording(1, (request) => {
      if (request.phase === "answer" && request.seat === 1 && failOnce) {
        failOnce = false;
        throw new Error("flaky");
      }
      return undefined;
    });
    const result = await runCouncil(base, model, { ...det(), maxRetries: 1 });
    const ends = result.events.filter((event) => event.type === "call.completed" || event.type === "call.failed");
    expect(ofType(ends, "call.failed")).toHaveLength(1);
    for (const event of ends) {
      expect(Number.isInteger(event.data.latencyMs)).toBe(true);
      expect(event.data.latencyMs as number).toBeGreaterThanOrEqual(0);
    }
  });

  it("keeps the previous text when a revision comes back empty", async () => {
    const { model } = recording(1, async (request, fallback) => {
      if (request.phase !== "revise") return undefined;
      const full = await fallback.complete(request);
      return { text: "  ", decisions: full.decisions ?? [] };
    });
    const result = await runCouncil(base, model);
    const revision = ofType(result.events, "revision.submitted")[0];
    const answer = ofType(result.events, "answer.submitted").find(
      (event) => event.seat === revision?.seat,
    );
    expect(revision?.data.text).toBe(answer?.data.text);
    expect(revision?.data.diffRatio).toBe(0);
  });

  it("throws and logs when an answer is empty", async () => {
    const model: ModelClient = {
      async complete() {
        return { text: "   " };
      },
    };
    const error = (await runCouncil(base, model).catch((caught: unknown) => caught)) as CouncilError;
    expect(error.code).toBe("empty_answer");
    const issues = ofType(error.events, "parse.failed").flatMap((event) => event.data.issues);
    expect(issues).toContain("empty_answer");
    expect(error.events.at(-1)?.type).toBe("session.failed");
  });

  describe("retry policy", () => {
    function failing(times: number, error: () => unknown) {
      let left = times;
      return recording(1, (request, fallback) => {
        if (request.phase === "answer" && request.seat === 1 && left > 0) {
          left -= 1;
          throw error();
        }
        return fallback.complete(request);
      });
    }

    it("retries up to 3 extra attempts with doubling backoff and records attempt x of y", async () => {
      const waits: number[] = [];
      const flaky = failing(3, () => new Error("busy"));
      const result = await runCouncil(base, flaky.model, {
        ...det(),
        maxRetries: 3,
        retryDelayMs: 1000,
        random: () => 0.5,
        sleep: async (ms) => {
          waits.push(ms);
        },
      });
      expect(waits).toEqual([1000, 2000, 4000]);
      const retries = ofType(result.events, "call.retry");
      expect(retries.map((event) => event.data)).toEqual([
        { next: 2, of: 4, delayMs: 1000 },
        { next: 3, of: 4, delayMs: 2000 },
        { next: 4, of: 4, delayMs: 4000 },
      ]);
    });

    it("gives up after the last retry", async () => {
      const waits: number[] = [];
      const down = failing(99, () => new Error("still down"));
      const error = (await runCouncil(base, down.model, {
        ...det(),
        maxRetries: 3,
        retryDelayMs: 10,
        sleep: async (ms) => {
          waits.push(ms);
        },
      }).catch((caught: unknown) => caught)) as CouncilError;
      expect(error.code).toBe("call_failed");
      expect(waits).toHaveLength(3);
      expect(ofType(error.events, "call.failed")).toHaveLength(4);
    });

    it("does not retry an error marked not retryable", async () => {
      const rejected = failing(1, () => Object.assign(new Error("HTTP 401"), { retryable: false }));
      const error = (await runCouncil(base, rejected.model, { ...det(), maxRetries: 3 }).catch((caught: unknown) => caught)) as CouncilError;
      expect(error.code).toBe("call_failed");
      expect(ofType(error.events, "call.failed")).toHaveLength(1);
      expect(ofType(error.events, "call.retry")).toHaveLength(0);
      expect(isRetryable(new Error("x"))).toBe(true);
      expect(isRetryable("x")).toBe(true);
    });

    it("waits for Retry-After instead of the backoff, capped", async () => {
      const waits: number[] = [];
      let n = 0;
      const limited = recording(1, (request, fallback) => {
        if (request.phase === "answer" && request.seat === 1 && n < 2) {
          n += 1;
          throw Object.assign(new Error("HTTP 429"), { retryAfterMs: n === 1 ? 7000 : 10 * 60_000 });
        }
        return fallback.complete(request);
      });
      await runCouncil(base, limited.model, {
        ...det(),
        maxRetries: 3,
        retryDelayMs: 1000,
        sleep: async (ms) => {
          waits.push(ms);
        },
      });
      expect(waits).toEqual([7000, MAX_RETRY_WAIT_MS]);
    });

    it("a stop during the wait ends the run without another attempt", async () => {
      const stop = new AbortController();
      const flaky = failing(5, () => new Error("busy"));
      const run = runCouncil(base, flaky.model, { ...det(), maxRetries: 3, retryDelayMs: 60_000, signal: stop.signal });
      await sleep(20);
      stop.abort();
      const error = (await run.catch((caught: unknown) => caught)) as CouncilError;
      expect(error.code).toBe("call_failed");
      expect(ofType(error.events, "call.failed")).toHaveLength(1);
    });
  });

  it("retries a throwing call when allowed and fails the session when not", async () => {
    let failures = 1;
    const flaky = recording(1, (request, fallback) => {
      if (request.phase === "answer" && request.seat === 1 && failures > 0) {
        failures -= 1;
        throw new Error("provider hiccup");
      }
      return fallback.complete(request);
    });
    const result = await runCouncil(base, flaky.model, { ...det(), maxRetries: 1 });
    expect(result.callCount).toBe(2 * 3 * 2 + 1);
    const trail = result.events
      .filter((event) => event.call === "answer.1.1")
      .map((event) => `${event.type}#${event.att}`);
    expect(trail).toEqual([
      "call.started#1",
      "call.failed#1",
      "call.retry#1",
      "call.started#2",
      "call.completed#2",
      "parse.succeeded#2",
      "answer.submitted#2",
    ]);
    const failed = ofType(result.events, "call.failed")[0];
    expect(failed).toMatchObject({ lvl: "error", data: { class: "error", message: "provider hiccup" } });

    const odd = recording(1, () => {
      throw "plain string failure";
    });
    const thrown = (await runCouncil(base, odd.model).catch((caught: unknown) => caught)) as CouncilError;
    expect(thrown.message).toContain("plain string failure");

    const strict = recording(1, () => {
      throw new Error("provider down");
    });
    const error = (await runCouncil(base, strict.model).catch((caught: unknown) => caught)) as CouncilError;
    expect(error.code).toBe("call_failed");
    expect(error.events.at(-1)).toMatchObject({ type: "session.failed", lvl: "error" });
  });

  it("reports a non-council throw as an internal failure", async () => {
    const model: ModelClient = {
      complete() {
        return { text: 5 } as never;
      },
    };
    const error = (await runCouncil(base, model).catch((caught: unknown) => caught)) as CouncilError;
    expect(error).toBeInstanceOf(CouncilError);
    expect(error.code).toBe("internal");
  });
});

describe("referee", () => {
  const profile = "claude:haiku";

  it("requires hakemProfileId and has no default model", async () => {
    const missing = { ...base } as { hakemProfileId?: null };
    delete missing.hakemProfileId;
    await expect(runCouncil(missing as typeof base, createMockModel(1))).rejects.toMatchObject({
      code: "hakem",
    });
  });

  it("with null: no summary, one skipped event, never calls the referee", async () => {
    const { model, requests } = refereeModel(() => {
      throw new Error("referee must not run");
    });
    for (const hakemProfileId of [null, "   "]) {
      const result = await runCouncil({ ...base, hakemProfileId }, model);
      expect(result.summaryUsed).toBe(false);
      expect(result.winnerSummary).toBeNull();
      expect(result.winnerText.length).toBeGreaterThan(2400);
      const skipped = ofType(result.events, "referee.summary.skipped");
      expect(skipped).toHaveLength(1);
      expect(skipped[0]?.data.reason).toBe("no_model");
      expect(ofType(result.events, "referee.summary.started")).toHaveLength(0);
    }
    expect(requests.some((request) => request.phase === "referee")).toBe(false);
  });

  it("below the threshold: no call, skipped", async () => {
    const { model, requests } = recording(1);
    const result = await runCouncil({ ...base, hakemProfileId: profile, summarizeOverChars: 5000 }, model);
    expect(requests.some((request) => request.phase === "referee")).toBe(false);
    expect(result.callCount).toBe(2 * 3 * 2);
    expect(ofType(result.events, "referee.summary.skipped")[0]?.data.reason).toBe("under_threshold");
  });

  it("at exactly the threshold: still no call", async () => {
    const probe = await runCouncil(base, refereeModel(() => "x").model);
    const exact = probe.winnerText.length;
    const run = refereeModel(() => "short 2024");
    const result = await runCouncil({ ...base, hakemProfileId: profile, summarizeOverChars: exact }, run.model);
    expect(run.requests.some((request) => request.phase === "referee")).toBe(false);
    expect(result.summaryUsed).toBe(false);
    const over = await runCouncil(
      { ...base, hakemProfileId: profile, summarizeOverChars: exact - 1 },
      refereeModel(() => "short 2024").model,
    );
    expect(over.summaryUsed).toBe(true);
  });

  it("above the threshold: exactly one call, with only the question and the winner's text", async () => {
    const run = refereeModel(() => "short 2024");
    const result = await runCouncil({ ...base, hakemProfileId: profile }, run.model);
    const calls = run.requests.filter((request) => request.phase === "referee");
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ seat: "hakem", hakemProfileId: profile, repair: false });
    expect(calls[0]?.sourceText).toBe(result.winnerText);
    expect(calls[0]?.targets).toBeUndefined();
    expect(calls[0]?.critiques).toBeUndefined();
    expect(result.callCount).toBe(2 * 3 * 2 + 1);
    expect(result.winnerSummary).toBe("short 2024");
    const order = ofType(result.events, "referee.summary.started").concat(
      ofType(result.events, "referee.summary.completed"),
    );
    expect(order.map((event) => event.seat)).toEqual(["hakem", "hakem"]);
    expect(order[1]?.data).toMatchObject({ profile, text: "short 2024" });
    const rankingAt = result.events.findIndex((event) => event.type === "ranking.final");
    const startedAt = result.events.findIndex((event) => event.type === "referee.summary.started");
    expect(startedAt).toBeGreaterThan(rankingAt);
  });

  it("repairs once when the summary adds a number", async () => {
    const run = refereeModel((request) => (request.repair ? "kept 2024" : "invented 1999"));
    const result = await runCouncil({ ...base, hakemProfileId: profile }, run.model);
    expect(result.summaryUsed).toBe(true);
    expect(result.winnerSummary).toBe("kept 2024");
    expect(result.callCount).toBe(2 * 3 * 2 + 2);
    const repair = run.requests.find((request) => request.repair === true);
    expect(repair?.repairReason).toBe("number_not_in_source");
    const failed = ofType(result.events, "parse.failed").find((event) => event.phase === "referee");
    expect(failed?.data.issues).toEqual(["number_not_in_source"]);
    expect(ofType(result.events, "parse.repair")[0]?.call).toBe("referee.2.hakem");
  });

  it("repairs once when the summary is longer than 40%", async () => {
    const run = refereeModel((request) => (request.repair ? "kept 2024" : "x".repeat(2000)));
    const result = await runCouncil({ ...base, hakemProfileId: profile }, run.model);
    expect(result.winnerSummary).toBe("kept 2024");
    expect(run.requests.find((request) => request.repair === true)?.repairReason).toBe("too_long");
  });

  it("falls back to the full text and logs failed when the repair fails too", async () => {
    const run = refereeModel(() => "x".repeat(5000));
    const result = await runCouncil({ ...base, hakemProfileId: profile }, run.model);
    expect(result.summaryUsed).toBe(false);
    expect(result.winnerSummary).toBeNull();
    expect(result.winnerText).toBe(LONG + "\nRevised round 2.");
    expect(result.callCount).toBe(2 * 3 * 2 + 2);
    const failed = ofType(result.events, "referee.summary.failed");
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({ lvl: "warn", data: { reason: "too_long" } });
    expect(ofType(result.events, "referee.summary.completed")).toHaveLength(0);
    expect(result.events.at(-1)?.type).toBe("session.completed");
  });

  it("rejects an empty summary", async () => {
    const run = refereeModel(() => "   ");
    const result = await runCouncil({ ...base, hakemProfileId: profile }, run.model);
    expect(result.summaryUsed).toBe(false);
    expect(ofType(result.events, "referee.summary.failed")[0]?.data.reason).toBe("empty");
  });

  it("leaves the council result untouched when the referee call throws", async () => {
    const plain = await runCouncil(base, refereeModel(() => "x").model);
    const broken = refereeModel(() => {
      throw new Error("referee offline");
    });
    const result = await runCouncil({ ...base, hakemProfileId: profile }, broken.model);
    expect(result.ranking).toEqual(plain.ranking);
    expect(result.winnerSeat).toBe(plain.winnerSeat);
    expect(result.winnerText).toBe(plain.winnerText);
    expect(result.winnerSummary).toBeNull();
    const failed = ofType(result.events, "referee.summary.failed")[0];
    expect(failed?.data).toMatchObject({ reason: "call_failed" });
    expect(result.events.at(-1)?.type).toBe("session.completed");
  });

  it("does not let the referee model change the ranking", async () => {
    const quiet = await runCouncil({ ...base, hakemProfileId: null }, refereeModel(() => "x").model);
    const loud = await runCouncil(
      { ...base, hakemProfileId: profile },
      refereeModel(() => "short 2024").model,
    );
    expect(loud.ranking).toEqual(quiet.ranking);
  });
});

describe("event envelope", () => {
  it("fills every field, with seq as the single order and injected ts and sid", async () => {
    const result = await runCouncil(base, createMockModel(1), det());
    const { events } = result;
    expect(result.sid).toBe("01JD0000000000000000000GLD");
    events.forEach((event, index) => {
      expect(Object.keys(event)).toEqual([
        "v", "sid", "seq", "ts", "t", "type", "cls", "lvl",
        "round", "phase", "seat", "call", "att", "parent", "data",
      ]);
      expect(event.v).toBe(1);
      expect(event.sid).toBe(result.sid);
      expect(event.seq).toBe(index + 1);
      expect(event.cls).toBe("core");
      // Every event reads the clock once, when it happens: the ticks are all different.
      expect((event.ts - 1_700_000_000_000) % 5).toBe(0);
    });
    expect(new Set(events.map((event) => event.ts)).size).toBe(events.length);
    // `seq` is the order of the log; `t` is when it happened. They agree inside one call.
    const lastOfCall = new Map<string, number>();
    for (const event of events) {
      if (event.call === null) continue;
      expect(event.t).toBeGreaterThanOrEqual(lastOfCall.get(event.call) ?? 0);
      lastOfCall.set(event.call, event.t);
    }
    expect(events[0]?.t).toBe(3);
    expect(events[0]?.ts).toBe(1_700_000_000_005);
  });

  it("names calls <phase>.<round>.<seat> and points parents at earlier events of the same call", async () => {
    const result = await runCouncil(
      { ...base, hakemProfileId: "claude:haiku", summarizeOverChars: 10 },
      createMockModel(1),
    );
    const bySeq = new Map(result.events.map((event) => [event.seq, event]));
    const called = result.events.filter((event) => event.call !== null);
    expect(called.length).toBeGreaterThan(0);
    for (const event of called) {
      expect(event.call).toMatch(/^(answer|critique|revise|referee)\.\d+\.(\d+|hakem)$/);
      if (!event.type.startsWith("referee.summary")) {
        expect(event.att).toBeGreaterThanOrEqual(1);
      }
      if (event.type === "call.started") expect(event.parent).toBeNull();
      if (event.parent !== null) {
        const parent = bySeq.get(event.parent);
        expect(event.parent).toBeLessThan(event.seq);
        expect(parent?.call).toBe(event.call);
      }
    }
    const answers = result.events.filter((event) => event.type === "answer.submitted");
    expect(answers.map((event) => event.call)).toEqual(["answer.1.0", "answer.1.1", "answer.1.2"]);
    const referee = result.events.filter((event) => event.call === "referee.2.hakem");
    expect(referee.map((event) => event.type)).toEqual([
      "referee.summary.started",
      "call.started",
      "call.completed",
      "referee.summary.completed",
    ]);
    const lifecycle = result.events.filter((event) => event.type.startsWith("session."));
    expect(lifecycle.every((event) => event.call === null && event.att === null)).toBe(true);
  });

  it("uses a fresh ULID and the real clocks when nothing is injected", async () => {
    const first = await runCouncil(base, createMockModel(1));
    const second = await runCouncil(base, createMockModel(1));
    expect(first.sid).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(second.sid).not.toBe(first.sid);
    expect(Math.abs((first.events[0]?.ts ?? 0) - Date.now())).toBeLessThan(60_000);
  });

  it("carries full text in protocol events and replays from core events alone", async () => {
    const result = await runCouncil(
      { ...base, agentCount: 4, rounds: 3, hakemProfileId: "claude:haiku", summarizeOverChars: 10 },
      createMockModel(7),
      det(),
    );
    const noise: CouncilEvent = {
      ...(result.events[3] as CouncilEvent),
      type: "call.raw",
      cls: "trace",
      lvl: "debug",
      data: { raw: "not needed for replay" },
    };
    const mixed = [...result.events.slice(0, 4), noise, ...result.events.slice(4)];
    const state = replaySession(mixed);
    expect(state.status).toBe("completed");
    expect(state.sid).toBe(result.sid);
    expect(state.question).toBe(base.question);
    expect(state.agentCount).toBe(4);
    expect(state.rounds).toHaveLength(3);
    expect(state.winnerSeat).toBe(result.winnerSeat);
    expect(state.winnerText).toBe(result.winnerText);
    expect(state.ranking).toEqual(result.ranking);
    expect(state.summary).toEqual({ state: "completed", text: result.winnerSummary });
    expect(replaySession(result.events)).toEqual(state);
    const last = state.rounds[2];
    expect(last?.critiques).toHaveLength(4);
    expect(last?.revisions).toHaveLength(4);
    expect(last?.labels).toHaveLength(4);
    expect(last?.table).toEqual(result.ranking);
    expect(state.rounds[0]?.revisions).toHaveLength(0);
    expect(state.rounds[0]?.w).not.toBeUndefined();

    const exported = exportNdjson(mixed);
    expect(exported).not.toContain("call.raw");
    expect(replaySession(parseNdjson(exported))).toEqual(state);
    expect(exportNdjson(mixed, [], { trace: true })).toContain("call.raw");
  });

  it("replays referee skip and failure outcomes", async () => {
    const skipped = replaySession((await runCouncil(base, createMockModel(1))).events);
    expect(skipped.summary).toEqual({ state: "skipped", reason: "no_model" });
    const run = refereeModel(() => "x".repeat(5000));
    const failed = replaySession(
      (await runCouncil({ ...base, hakemProfileId: "claude:haiku" }, run.model)).events,
    );
    expect(failed.summary).toEqual({ state: "failed", reason: "too_long" });
    expect(replaySession([]).status).toBe("running");
  });

  it("rejects ndjson that is not an ordered v1 log", () => {
    expect(() => parseNdjson('{"v":2,"seq":1,"type":"x"}')).toThrow(/not a council event/);
    expect(() => parseNdjson('{"v":1,"seq":"1","type":"x"}')).toThrow(/not a council event/);
    expect(() => parseNdjson('"text"')).toThrow(/not a council event/);
    expect(() =>
      parseNdjson('{"v":1,"seq":2,"type":"x"}\n{"v":1,"seq":2,"type":"x"}'),
    ).toThrow(/seq must rise/);
    expect(parseNdjson("\n")).toEqual([]);
  });
});

describe("golden ndjson", () => {
  it("matches the committed fake-model recording", async () => {
    const result = await runCouncil(base, createMockModel(1), det());
    const ndjson = exportNdjson(result.events);
    if (process.env.UPDATE_GOLDEN === "1") {
      mkdirSync(path.dirname(goldenPath), { recursive: true });
      writeFileSync(goldenPath, ndjson);
    }
    const committed = readFileSync(goldenPath, "utf8");
    expect(ndjson).toBe(committed);
    expect(ndjson).not.toContain(process.env.HOME ?? "/Users/");
    expect(replaySession(parseNdjson(committed)).winnerSeat).toBe(result.winnerSeat);
  });
});

describe("golden leak test", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  const leaks = [
    "sk-abcdEFGH12345678",
    "sk-ant-test-AbCdEf_1234567890",
    "AIzaSyA1234567890abcdefghijk",
    "ghp_1234567890abcdefghijkl",
    "Bearer abcDEF123.456-xyz",
    "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dBjftJeZ4CVPmB92K27uhbUJU1p1r",
    "/Users/leaktest/project",
  ];

  it("leaves no raw secret in an export, whatever event carries it", async () => {
    vi.stubEnv("HOME", "/Users/leaktest");
    const envSecret = "from-the-env-var-value";
    const question = `Why does ${leaks.join(" and ")} appear? Use ${envSecret}.`;
    const { model } = recording(4, async (request, fallback) => {
      const reply = await fallback.complete(request);
      if (request.phase === "answer") return { text: `${reply.text} ${leaks.join(" ")} ${envSecret}` };
      return reply;
    });
    const result = await runCouncil(
      { ...base, question, seed: 4, hakemProfileId: "claude:haiku", summarizeOverChars: 10 },
      model,
      det(),
    );
    const raw = JSON.stringify(result.events);
    for (const secret of [...leaks, envSecret]) expect(raw).toContain(secret);

    const exported = exportNdjson(result.events, [envSecret]);
    for (const secret of [...leaks, envSecret]) expect(exported).not.toContain(secret);
    expect(exported).not.toContain("/Users/leaktest");
    expect(exported).not.toContain("sk-ant-");
    expect(exported).not.toContain("AIza");
    expect(exported).not.toContain("ghp_");
    expect(exported).not.toContain("eyJ");
    expect(exported).toContain("[REDACTED]");
    expect(exported).toContain("~/project");

    const withTrace = exportNdjson(result.events, [envSecret], { trace: true });
    for (const secret of [...leaks, envSecret]) expect(withTrace).not.toContain(secret);

    const single = redactEvent(result.events[0] as CouncilEvent, [envSecret]);
    expect(JSON.stringify(single)).not.toContain("sk-ant-");
    expect(result.events[0]?.data.question).toBe(question);
  });
});

describe("onEvent", () => {
  it("sees every event once, in seq order, and does not change the log", async () => {
    const seen: CouncilEvent[] = [];
    const plain = await runCouncil(base, createMockModel(1), det());
    const watched = await runCouncil(base, createMockModel(1), {
      ...det(),
      onEvent: (event) => seen.push(event),
    });
    expect(seen).toEqual(watched.events);
    expect(seen.map((event) => event.seq)).toEqual(seen.map((_, index) => index + 1));
    expect(JSON.stringify(watched.events)).toBe(JSON.stringify(plain.events));
  });
});

describe("per-seat timing and progress", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  /** Seat 2 is slow (1500 ms), the others take 200 ms. The clocks are fake and advance with the timers. */
  async function slowSeatRun(extra: Partial<RunOptions> = {}) {
    vi.useFakeTimers({ now: 1_700_000_000_000 });
    const mock = createMockModel(1);
    const model: ModelClient = {
      async complete(request) {
        const wait = request.seat === 2 ? 1500 : 200;
        await new Promise((resolve) => setTimeout(resolve, wait));
        return mock.complete(request);
      },
    };
    const progress: Array<{ at: number; type: string; seat: unknown; call: string | null }> = [];
    const logged: Array<{ at: number; seq: number; type: string; seat: unknown }> = [];
    const started = Date.now();
    const running = runCouncil(base, model, {
      sid: "01JD0000000000000000000TMG",
      now: () => Date.now(),
      monotonic: () => Date.now(),
      onProgress: (event) => progress.push({ at: Date.now() - started, type: event.type, seat: event.seat, call: event.call }),
      onEvent: (event) => logged.push({ at: Date.now() - started, seq: event.seq, type: event.type, seat: event.seat }),
      ...extra,
    });
    await vi.runAllTimersAsync();
    const result = await running;
    return { result, progress, logged };
  }

  it("measures every call on its own clock, whichever seat is slow", async () => {
    const { result } = await slowSeatRun();
    const latency = (call: string) =>
      result.events.find((event) => event.type === "call.completed" && event.call === call)?.data.latencyMs;
    expect(latency("answer.1.0")).toBe(200);
    expect(latency("answer.1.1")).toBe(200);
    expect(latency("answer.1.2")).toBe(1500);
  });

  it("stamps ts and t when an event happened, not when its phase was written to the log", async () => {
    const { result } = await slowSeatRun();
    const at = (call: string, type: string) => result.events.find((event) => event.call === call && event.type === type);
    for (const [call, wait] of [["answer.1.0", 200], ["answer.1.2", 1500]] as const) {
      const begin = at(call, "call.started");
      const end = at(call, "call.completed");
      expect(end!.t - begin!.t).toBe(wait);
      expect(end!.ts - begin!.ts).toBe(wait);
    }
    // The log keeps seat order even though seat 0 finished first and seat 2 last.
    const seats = result.events.filter((event) => event.type === "answer.submitted").map((event) => event.seat);
    expect(seats).toEqual([0, 1, 2]);
  });

  it("tells onProgress when each seat is done, before the slow seat and before the log has it", async () => {
    const { progress, logged } = await slowSeatRun();
    const submitted = (list: Array<{ at: number; type: string; seat: unknown }>, seat: number) =>
      list.find((item) => item.type === "answer.submitted" && item.seat === seat)!;
    expect(submitted(progress, 0).at).toBe(200);
    expect(submitted(progress, 1).at).toBe(200);
    expect(submitted(progress, 2).at).toBe(1500);
    // The log gets the whole phase together, once the slow seat is done.
    expect(submitted(logged, 0).at).toBe(1500);
    expect(submitted(logged, 1).at).toBe(1500);
  });

  it("does not change the log and does not tell onProgress about phase events", async () => {
    const plain = await slowSeatRun();
    const watched = await slowSeatRun({ onProgress: () => undefined });
    expect(JSON.stringify(watched.result.events)).toBe(JSON.stringify(plain.result.events));
    expect(plain.progress.some((item) => item.type === "phase.started")).toBe(false);
    // Every progress event reaches the log later with the same type, seat and call.
    const keyed = (list: Array<{ type: string; seat: unknown; call: string | null }>) =>
      list.map((item) => `${item.type}|${item.seat}|${item.call}`).sort();
    const buffered = plain.result.events.filter((event) => event.call !== null || event.phase === "referee");
    expect(keyed(plain.progress)).toEqual(keyed(buffered));
  });
});
