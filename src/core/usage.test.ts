import { describe, expect, it } from "vitest";
import { callExtras, sessionStats } from "@/inspector/stats";
import { runCouncil } from "./engine.ts";
import { createMockModel } from "./mockModel.ts";
import type { ModelClient } from "./types.ts";

describe("token usage in the event log", () => {
  it("writes the provider's counts on call.completed, where the inspector reads them", async () => {
    const inner = createMockModel(4);
    const model: ModelClient = {
      complete: async (request, hooks) => ({ ...(await inner.complete(request, hooks)), usage: { input: 10, output: 5, total: 15 } }),
    };
    const { events } = await runCouncil({ question: "Q?", seed: 4, hakemProfileId: null }, model);
    const done = events.filter((event) => event.type === "call.completed");
    expect(done.length).toBeGreaterThan(0);
    expect(done.every((event) => JSON.stringify(event.data.usage) === '{"input":10,"output":5,"total":15}')).toBe(true);
    expect(callExtras(events, done[0]!.call!).usage).toEqual({ input: 10, output: 5, total: 15 });
    const first = sessionStats(events).phases[0]!;
    expect(first.split).toEqual({ input: first.calls * 10, output: first.calls * 5 });
    expect(sessionStats(events).phases.reduce((sum, phase) => sum + (phase.tokens ?? 0), 0)).toBe(done.length * 15);
  });

  it("leaves the field out when nothing was reported", async () => {
    const { events } = await runCouncil({ question: "Q?", seed: 4, hakemProfileId: null }, createMockModel(4));
    expect(events.filter((event) => event.type === "call.completed").some((event) => "usage" in event.data)).toBe(false);
  });
});
