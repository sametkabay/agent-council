import { afterEach, describe, expect, it, vi } from "vitest";
import { replaySession } from "@/core/replay";
import type { CouncilEvent } from "@/core/types";
import { reduceAll } from "@/hall/stage";
import sample from "@/testing/mock-session.json";
import { loadDemoRecording, playDemoRecording } from "./demoPlayer.ts";

const instant = async () => undefined;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("demo recording player", () => {
  it("plays agent-council/demo-session v1 start to finish without a single fetch", async () => {
    const fetchSpy = vi.fn(() => {
      throw new Error("a replay must not touch the network");
    });
    vi.stubGlobal("fetch", fetchSpy);
    const XHR = vi.fn(() => {
      throw new Error("a replay must not open a request");
    });
    vi.stubGlobal("XMLHttpRequest", XHR);
    vi.stubGlobal("WebSocket", XHR);
    vi.stubGlobal("EventSource", XHR);

    const seen: CouncilEvent[] = [];
    const playback = await playDemoRecording(sample, { sleep: instant, onEvent: (event) => seen.push(event) });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(XHR).not.toHaveBeenCalled();
    expect(seen).toEqual(playback.events);
    expect(seen.map((event) => event.seq)).toEqual(seen.map((_, index) => (seen[0]?.seq ?? 1) + index));
    const state = replaySession(seen);
    expect(state.status).toBe("completed");
    expect(state.rounds).toHaveLength(2);
    expect(state.summary.state).toBe("completed");
    expect(state.winnerText).not.toBeNull();
    // The hall's stage reducer takes the same events.
    expect(reduceAll(seen, 3).status).toBe("completed");
  });

  it("paces events with the recorded clock", async () => {
    const waits: number[] = [];
    await playDemoRecording(sample, {
      sleep: async (ms) => {
        waits.push(ms);
      },
    });
    expect(waits.length).toBeGreaterThan(10);
  });

  it("stops at once when aborted", async () => {
    const controller = new AbortController();
    const seen: CouncilEvent[] = [];
    await playDemoRecording(sample, {
      signal: controller.signal,
      sleep: instant,
      onEvent: (event) => {
        seen.push(event);
        if (seen.length === 3) controller.abort();
      },
    });
    expect(seen).toHaveLength(3);
  });

  it("rejects recordings that are not valid, and empty ones", () => {
    expect(() => loadDemoRecording(null)).toThrow(/object/);
    expect(() => loadDemoRecording({ ...sample, events: [] })).toThrow(/no events/);
    expect(() => loadDemoRecording({ ...sample, events: [{ type: "session.created" }] })).toThrow(/event 1/);
    expect(loadDemoRecording(sample).generatedWith).toMatch(/mock/);
  });
});
