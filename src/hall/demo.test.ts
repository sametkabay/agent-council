import { describe, expect, it } from "vitest";
import { replaySession } from "@/core/replay";
import { createMockModel } from "@/core/mockModel";
import {
  DEMO_NAMES,
  DEMO_REFEREE_ID,
  demoConfig,
  demoLatency,
  demoQuestion,
  runDemo,
  withLatency,
} from "./demo.ts";
import { buildResultView } from "./resultView.ts";
import { reduceAll } from "./stage.ts";

const instant = async () => undefined;

describe("keyless demo", () => {
  it("plays a full session with the mock model and no network", async () => {
    const calls = globalThis.fetch;
    globalThis.fetch = (() => {
      throw new Error("the demo must not touch the network");
    }) as typeof fetch;
    try {
      const events: string[] = [];
      const record = await runDemo({
        agentCount: 4,
        rounds: 3,
        locale: "en",
        seed: 11,
        sleep: instant,
        onEvent: (event) => events.push(event.type),
      });
      expect(record.status).toBe("completed");
      expect(record.events.map((event) => event.type)).toEqual(events);
      expect(record.question).toBe(demoQuestion("en"));
      expect(record.lazy).toEqual({});
      expect(record.winnerSeat).not.toBeNull();
      const state = replaySession(record.events);
      expect(state.agentCount).toBe(4);
      expect(state.rounds).toHaveLength(3);
      expect(state.status).toBe("completed");
    } finally {
      globalThis.fetch = calls;
    }
  });

  it("lets the referee shorten the winner, so the whole hall gets used", async () => {
    const record = await runDemo({ agentCount: 3, rounds: 2, locale: "tr", seed: 2, sleep: instant });
    const view = buildResultView(record.events);
    expect(view.summary.state).toBe("completed");
    expect(view.question).toBe(demoQuestion("tr"));
    const stage = reduceAll(record.events, 3);
    expect(stage.referee).toBe("done");
    expect(stage.status).toBe("completed");
  });

  it("is deterministic for a seed", async () => {
    const run = (seed: number) =>
      runDemo({ agentCount: 3, rounds: 2, locale: "en", seed, sleep: instant }).then((record) =>
        // latencyMs is the wall clock of the call (AGE-71), so it is the one field a seed does not fix.
        record.events.map((event) => [event.type, event.seat, { ...event.data, latencyMs: undefined }]),
      );
    expect(await run(5)).toEqual(await run(5));
    expect(await run(5)).not.toEqual(await run(6));
  });

  it("describes a config the app can validate, with no referee profile and no keys", () => {
    const config = demoConfig(3, 2, "en");
    expect(config.defaults.seats).toHaveLength(3);
    expect(config.referee.profileId).toBeNull();
    expect(JSON.stringify(config)).not.toMatch(/key|token|secret/i);
    expect(DEMO_REFEREE_ID).toBe("demo-referee");
    expect(DEMO_NAMES).toHaveLength(6);
  });

  it("adds a believable, deterministic delay per call", async () => {
    const waits: number[] = [];
    const model = withLatency(createMockModel(3), 3, async (ms) => {
      waits.push(ms);
    });
    await model.complete({ phase: "answer", round: 1, seat: 0, question: "q", prompt: "p" });
    await model.complete({ phase: "referee", round: 2, seat: "hakem", question: "q", prompt: "p", sourceText: "abc" });
    expect(waits).toEqual([demoLatency(3, 1, 0), demoLatency(3, 2, "hakem")]);
    for (const wait of waits) {
      expect(wait).toBeGreaterThanOrEqual(700);
      expect(wait).toBeLessThan(1500);
    }
    expect(demoLatency(3, 1, 0)).toBe(demoLatency(3, 1, 0));
  });
});
