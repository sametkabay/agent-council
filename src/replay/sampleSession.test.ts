import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { replaySession } from "@/core/replay";
import { validateEvents } from "@/core/session";
import { reduceAll } from "@/hall/stage";
import sample from "@/demo/sample-session.json";
import { loadDemoRecording, playDemoRecording, recordedNames } from "./demoPlayer.ts";
import { findLeaks } from "./recording.ts";

const createHttpModel = vi.hoisted(() => vi.fn());
vi.mock("@/providers-http/client", () => ({ createHttpModel }));

const file = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "demo", "sample-session.json");
const instant = async () => undefined;

afterEach(() => {
  vi.unstubAllGlobals();
  createHttpModel.mockClear();
});

describe("src/demo/sample-session.json (the real recording)", () => {
  it("is an agent-council/demo-session v1 made by a named cheap model", () => {
    const playback = loadDemoRecording(sample);
    expect(sample.kind).toBe("agent-council/demo-session");
    expect(sample.v).toBe(1);
    expect(playback.generatedWith).toMatch(/^cursor-agent (composer-2\.5|grok-4\.7-low)$/);
    expect(playback.generatedWith).not.toMatch(/mock/i);
    expect(playback.note).toMatch(/never calls a provider/);
  });

  it("is a complete 3-seat, 2-round session on the M1 event envelope", () => {
    const checked = validateEvents(sample.events);
    expect(checked.ok).toBe(true);
    const { events } = loadDemoRecording(sample);
    expect(events.every((event) => event.cls === "core" && event.v === 1)).toBe(true);
    expect(events.map((event) => event.seq)).toEqual(events.map((_, index) => index + 1));
    const state = replaySession(events);
    expect(state.status).toBe("completed");
    expect(state.agentCount).toBe(3);
    expect(state.rounds).toHaveLength(2);
    expect(reduceAll(events, 3).status).toBe("completed");
  });

  it("holds no key, token, e-mail address or local path", () => {
    const text = readFileSync(file, "utf8");
    expect(findLeaks(text)).toEqual([]);
    expect(text).not.toMatch(/api[-_]?key|authorization|\.env|credentials/i);
  });

  it("plays start to finish without a provider call", async () => {
    const fetchSpy = vi.fn(() => {
      throw new Error("a replay must not touch the network");
    });
    vi.stubGlobal("fetch", fetchSpy);
    const seen: number[] = [];
    const playback = await playDemoRecording(sample, { sleep: instant, onEvent: (event) => seen.push(event.seq) });
    expect(seen).toEqual(playback.events.map((event) => event.seq));
    expect(fetchSpy).toHaveBeenCalledTimes(0);
    expect(createHttpModel).toHaveBeenCalledTimes(0);
  });

  it("names the seats after the recording model", () => {
    expect(recordedNames("cursor-agent composer-2.5", 2)).toEqual({
      seats: ["composer-2.5 #1", "composer-2.5 #2"],
      referee: "composer-2.5",
    });
    expect(recordedNames("mock model, seed 7", 3)).toBeNull();
  });
});
