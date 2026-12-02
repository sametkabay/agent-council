import { describe, expect, it } from "vitest";
import type { CouncilEvent } from "@/core/types";
import type { CheckpointRecord, SessionRecord } from "@/storage/db";
import { makeEvent } from "@/testing/sampleEvents";
import { testConfig, type ModelSpec } from "@/testing/testConfig";
import { beatWhileRunning, canResume, checkpointToRecord, INTERRUPTED, missingKeys, recoverCheckpoints, runIsLive } from "./resume.ts";
import { wasStopped } from "./stopped.ts";

const config = testConfig({
  agentCount: 3,
  seats: [{ provider: "openai", model: "a" }, { provider: "openai", model: "b" }, { provider: "anthropic", model: "c" }] as ModelSpec[],
  referee: "none",
});

describe("missingKeys", () => {
  it("lists each key slot once, with the models that read it", () => {
    const missing = missingKeys(config, () => false);
    expect(missing.map((item) => item.keyRef).sort()).toEqual(["anthropic", "openai"]);
    expect(missing.find((item) => item.keyRef === "openai")?.labels).toHaveLength(2);
  });

  it("is empty when the vault has every key", () => {
    expect(missingKeys(config, () => true)).toEqual([]);
    expect(missingKeys(config, (keyRef) => keyRef === "openai").map((item) => item.keyRef)).toEqual(["anthropic"]);
  });
});

function checkpoint(events: CouncilEvent[], sid = "S1"): CheckpointRecord {
  return { sid, createdAt: 10, updatedAt: 99, question: "Q?", config, events };
}

const created = makeEvent(1, "session.created");

describe("checkpoints left by a tab that closed", () => {
  it("become a failed session that ends in an `interrupted` failure and can be continued", () => {
    const record = checkpointToRecord(checkpoint([created, makeEvent(2, "session.started")]))!;
    expect(record.status).toBe("failed");
    expect(record.events.at(-1)).toMatchObject({ type: "session.failed", seq: 3, data: { code: INTERRUPTED } });
    expect(canResume(record)).toBe(true);
    expect(wasStopped(record.events)).toBe(false);
    expect(record.createdAt).toBe(10);
  });

  it("are left out when the session finished or has no start", () => {
    expect(checkpointToRecord(checkpoint([created, makeEvent(2, "session.completed")]))).toBeNull();
    expect(checkpointToRecord(checkpoint([]))).toBeNull();
    expect(checkpointToRecord(checkpoint([makeEvent(2, "session.started")]))).toBeNull();
  });

  it("are saved once and removed; a saved session that is further along wins", async () => {
    const saved = new Map<string, SessionRecord>();
    const removed: string[] = [];
    const store = {
      listCheckpoints: async () => [
        checkpoint([created, makeEvent(2, "session.started")], "A"),
        checkpoint([created], "B"),
      ],
      getSession: async (sid: string) => saved.get(sid),
      saveSession: async (record: SessionRecord) => void saved.set(record.sid, record),
      deleteCheckpoint: async (sid: string) => void removed.push(sid),
    };
    saved.set("B", { sid: "B", createdAt: 1, question: "Q?", status: "failed", winnerSeat: null, config, events: [created, makeEvent(2, "session.started")], lazy: {} });
    const turned = await recoverCheckpoints(store, { busy: false, secrets: () => [] });
    expect(turned).toBe(1);
    expect([...saved.keys()].sort()).toEqual(["A", "B"]);
    expect(saved.get("B")!.events).toHaveLength(2);
    expect(removed.sort()).toEqual(["A", "B"]);
  });

  it("are not touched while another tab has a run going", async () => {
    let listed = false;
    const store = {
      listCheckpoints: async () => ((listed = true), []),
      getSession: async () => undefined,
      saveSession: async () => undefined,
      deleteCheckpoint: async () => undefined,
    };
    expect(await recoverCheckpoints(store, { busy: true, secrets: () => [] })).toBe(0);
    expect(listed).toBe(false);
  });
});

describe("the run beat", () => {
  function storage() {
    const data = new Map<string, string>();
    return {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => void data.set(key, value),
      removeItem: (key: string) => void data.delete(key),
    };
  }

  it("says a run is live for a few seconds, and clears when it ends", () => {
    const store = storage();
    expect(runIsLive(1_000, store)).toBe(false);
    const stop = beatWhileRunning(() => 1_000, store);
    expect(runIsLive(5_000, store)).toBe(true);
    expect(runIsLive(1_000 + 20_000, store)).toBe(false);
    stop();
    expect(runIsLive(5_000, store)).toBe(false);
  });
});
