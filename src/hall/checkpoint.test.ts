import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMockModel } from "@/core/mockModel";
import { runCouncil } from "@/core/engine";
import { testConfig } from "@/testing/testConfig";
import { openSessionStore, CHECKPOINT_LIMIT } from "@/storage/db";
import { createCheckpointWriter } from "./checkpoint.ts";

let counter = 0;
afterEach(() => vi.useRealTimers());

async function events() {
  const result = await runCouncil({ question: "Q?", seed: 1, hakemProfileId: null }, createMockModel(1), { sid: "S1" });
  return result.events;
}

describe("checkpoint writer", () => {
  it("writes the events so far on a timer, and keeps them after a reload", async () => {
    const name = `cp-${(counter += 1)}`;
    const store = await openSessionStore(name);
    const all = await events();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const writer = createCheckpointWriter({ store, config: testConfig(), question: "Q?", secrets: () => [], intervalMs: 500 });
    for (const event of all.slice(0, 5)) writer.push(event);
    await vi.advanceTimersByTimeAsync(600);
    await writer.flush();
    vi.useRealTimers();
    store.close();
    // A new connection is the reload.
    const again = await openSessionStore(name);
    const [saved] = await again.listCheckpoints();
    expect(saved?.sid).toBe("S1");
    expect(saved?.events).toHaveLength(5);
    expect(saved?.question).toBe("Q?");
    again.close();
  });

  it("writes at once on flush, and finish removes the checkpoint", async () => {
    const store = await openSessionStore(`cp-${(counter += 1)}`);
    const all = await events();
    const writer = createCheckpointWriter({ store, config: testConfig(), question: "Q?", secrets: () => [], intervalMs: 60_000 });
    for (const event of all.slice(0, 3)) writer.push(event);
    await writer.flush();
    expect((await store.listCheckpoints())[0]?.events).toHaveLength(3);
    for (const event of all.slice(3, 8)) writer.push(event);
    await writer.flush();
    expect((await store.listCheckpoints())[0]?.events).toHaveLength(8);
    await writer.finish();
    expect(await store.listCheckpoints()).toEqual([]);
    store.close();
  });

  it("keeps no key: the question and events are scrubbed on the way to disk", async () => {
    const store = await openSessionStore(`cp-${(counter += 1)}`);
    const all = await events();
    const secret = "sk-test-FAKEKEY1234567890";
    const writer = createCheckpointWriter({ store, config: testConfig(), question: `use ${secret}`, secrets: () => [secret] });
    for (const event of all.slice(0, 3)) writer.push(event);
    await writer.flush();
    expect(JSON.stringify(await store.listCheckpoints())).not.toContain(secret);
    store.close();
  });

  it("survives a store that fails", async () => {
    const all = await events();
    const writer = createCheckpointWriter({
      store: { saveCheckpoint: () => Promise.reject(new Error("quota")), deleteCheckpoint: () => Promise.reject(new Error("quota")) },
      config: testConfig(),
      question: "Q?",
      secrets: () => [],
    });
    writer.push(all[0]!);
    await expect(writer.flush()).resolves.toBeUndefined();
    await expect(writer.finish()).resolves.toBeUndefined();
  });

  it("keeps only the newest few checkpoints", async () => {
    const store = await openSessionStore(`cp-${(counter += 1)}`);
    for (let i = 0; i < CHECKPOINT_LIMIT + 2; i += 1) {
      await store.saveCheckpoint(
        { sid: `s${i}`, createdAt: i, updatedAt: i, question: "Q", config: testConfig(), events: [] },
        [],
      );
    }
    const kept = (await store.listCheckpoints()).map((c) => c.sid);
    expect(kept).toHaveLength(CHECKPOINT_LIMIT);
    expect(kept[0]).toBe(`s${CHECKPOINT_LIMIT + 1}`);
    store.close();
  });
});
