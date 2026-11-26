import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { createMockModel } from "@/core/mockModel";
import { runCouncil } from "@/core/engine";
import { draftToConfig, createInitialSetup } from "@/hall/setup";
import { openSessionStore, redactRecord, type SessionRecord } from "./db.ts";

let counter = 0;
const fresh = () => openSessionStore(`db-test-${(counter += 1)}`);

async function record(sid: string, createdAt: number, question = "Q?"): Promise<SessionRecord> {
  const draft = createInitialSetup();
  draft.seats = draft.seats.map(() => ({ provider: "openai", model: "m" }));
  draft.referee = { mode: "none" };
  const result = await runCouncil(
    { question, seed: 1, hakemProfileId: null },
    createMockModel(1),
    { sid },
  );
  return {
    sid,
    createdAt,
    question,
    status: "completed",
    winnerSeat: result.winnerSeat,
    config: draftToConfig(draft, { lang: "en", theme: "dark" }),
    events: result.events,
    lazy: {},
  };
}

describe("IndexedDB session history", () => {
  it("saves, lists newest first, opens and deletes sessions", async () => {
    const store = await fresh();
    await store.saveSession(await record("A", 100, "first"), []);
    await store.saveSession(await record("B", 300, "third"), []);
    await store.saveSession(await record("C", 200, "second"), []);
    expect((await store.listSessions()).map((item) => item.question)).toEqual(["third", "second", "first"]);
    const opened = await store.getSession("C");
    expect(opened?.events.length).toBeGreaterThan(10);
    expect(opened?.status).toBe("completed");
    await store.deleteSession("C");
    expect(await store.getSession("C")).toBeUndefined();
    expect((await store.listSessions()).map((item) => item.sid)).toEqual(["B", "A"]);
    store.close();
  });

  it("history survives closing and reopening the database", async () => {
    const name = `db-persist-${(counter += 1)}`;
    const first = await openSessionStore(name);
    await first.saveSession(await record("P", 1), []);
    first.close();
    const second = await openSessionStore(name);
    expect((await second.listSessions()).map((item) => item.sid)).toEqual(["P"]);
    second.close();
  });

  it("stores the config through the schema, and a corrupt one loads as null", async () => {
    const store = await fresh();
    expect(await store.loadConfig()).toBeNull();
    const draft = createInitialSetup();
    draft.seats = draft.seats.map(() => ({ provider: "gemini", model: "typed" }));
    draft.referee = { mode: "none" };
    const config = draftToConfig(draft, { lang: "tr", theme: "light" });
    await store.saveConfig(config);
    expect(await store.loadConfig()).toEqual(config);
    await store.saveConfig({ ...config, version: 9 } as unknown as typeof config);
    expect(await store.loadConfig()).toBeNull();
    store.close();
  });

  it("redactRecord drops trace events and scrubs every text field", async () => {
    const base = await record("R", 1, "uses plain-secret-key-000111");
    const trace = { ...base.events[0]!, seq: 999, type: "call.delta" as const, cls: "trace" as const };
    const out = redactRecord(
      { ...base, events: [...base.events, trace], lazy: { "0": { ok: false, reason: "plain-secret-key-000111" } } },
      ["plain-secret-key-000111"],
    );
    expect(out.events.some((event) => event.cls === "trace")).toBe(false);
    expect(JSON.stringify(out)).not.toContain("plain-secret-key-000111");
  });
});
