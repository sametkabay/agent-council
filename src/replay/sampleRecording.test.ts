import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { replaySession } from "@/core/replay";
import { buildSampleRecording } from "./sampleRecording.ts";
import { loadDemoRecording } from "./demoPlayer.ts";

const samplePath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "demo", "sample-session.json");

describe("sample-session.json", () => {
  it("is the committed output of the generator", async () => {
    const built = `${JSON.stringify(await buildSampleRecording(), null, 2)}\n`;
    if (process.env.UPDATE_SAMPLE === "1") writeFileSync(samplePath, built);
    expect(readFileSync(samplePath, "utf8")).toBe(built);
  });

  it("is a complete session with a retry and a repair for the inspector", () => {
    const { events } = loadDemoRecording(JSON.parse(readFileSync(samplePath, "utf8")));
    const types = new Set(events.map((event) => event.type));
    for (const type of ["call.failed", "call.retry", "parse.repair", "referee.summary.completed"]) {
      expect(types.has(type as never), type).toBe(true);
    }
    const state = replaySession(events);
    expect(state.status).toBe("completed");
    expect(state.rounds).toHaveLength(2);
  });
});
