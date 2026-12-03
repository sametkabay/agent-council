import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { createMockModel } from "@/core/mockModel";
import { runCouncil } from "@/core/engine";
import { testConfig } from "@/testing/testConfig";
import { openDB } from "idb";
import type { ComposerRecord } from "@/models/composer";
import { createModelEntry, MODEL_LIMIT, type ModelDraft } from "@/models/types";
import { DB_VERSION, ModelLimitError, openSessionStore, redactRecord, type SessionRecord } from "./db.ts";

let counter = 0;
const fresh = () => openSessionStore(`db-test-${(counter += 1)}`);

async function recordFor(sid: string, createdAt: number, question = "Q?"): Promise<SessionRecord> {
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
    config: testConfig(),
    events: result.events,
    lazy: {},
  };
}

describe("IndexedDB session history", () => {
  it("saves, lists newest first, opens and deletes sessions", async () => {
    const store = await fresh();
    await store.saveSession(await recordFor("A", 100, "first"), []);
    await store.saveSession(await recordFor("B", 300, "third"), []);
    await store.saveSession(await recordFor("C", 200, "second"), []);
    expect((await store.listSessions()).map((item) => item.question)).toEqual(["third", "second", "first"]);
    const opened = await store.getSession("C");
    expect(opened?.events.length).toBeGreaterThan(10);
    expect(opened?.status).toBe("completed");
    await store.deleteSession("C");
    expect(await store.getSession("C")).toBeUndefined();
    expect((await store.listSessions()).map((item) => item.sid)).toEqual(["B", "A"]);
    store.close();
  });

  it("lists the winner's model name from the config the session ran with", async () => {
    const store = await fresh();
    const record = await recordFor("W", 100);
    await store.saveSession(record, []);
    await store.saveSession({ ...record, sid: "F", createdAt: 200, status: "failed", winnerSeat: null }, []);
    const [failed, won] = await store.listSessions();
    const seatProfile = record.config.profiles.find((profile) => profile.id === record.config.defaults.seats[record.winnerSeat ?? 0]);
    expect(won?.winnerLabel).toBe(seatProfile?.label?.trim() || seatProfile?.model);
    expect(won?.winnerLabel).toBeTruthy();
    expect(failed?.winnerLabel).toBeNull();
    store.close();
  });

  it("history survives closing and reopening the database", async () => {
    const name = `db-persist-${(counter += 1)}`;
    const first = await openSessionStore(name);
    await first.saveSession(await recordFor("P", 1), []);
    first.close();
    const second = await openSessionStore(name);
    expect((await second.listSessions()).map((item) => item.sid)).toEqual(["P"]);
    second.close();
  });

  it("stores the config through the schema, and a corrupt one loads as null", async () => {
    const store = await fresh();
    expect(await store.loadConfig()).toBeNull();
    const config = testConfig({ seats: { provider: "gemini", model: "typed" }, lang: "tr", theme: "light" });
    await store.saveConfig(config);
    expect(await store.loadConfig()).toEqual(config);
    await store.saveConfig({ ...config, version: 9 } as unknown as typeof config);
    expect(await store.loadConfig()).toBeNull();
    store.close();
  });

  it("keeps the composer record across reopening; a corrupt one loads as null", async () => {
    const name = `db-composer-${(counter += 1)}`;
    const first = await openSessionStore(name);
    expect(await first.loadComposer()).toBeNull();
    const record: ComposerRecord = { version: 1, agentCount: 4, rounds: 3, seatModelIds: ["m-abc1", null, "m-abc2", null, null, null], referee: "none" };
    await first.saveComposer(record);
    first.close();
    const again = await openSessionStore(name);
    expect(await again.loadComposer()).toEqual(record);
    await again.saveComposer({ ...record, referee: "gpt-4o" } as never);
    expect(await again.loadComposer()).toBeNull();
    again.close();
  });

  it("the composer record holds no question: clearing the history leaves it, resetting everything removes it", async () => {
    const store = await fresh();
    const record: ComposerRecord = { version: 1, agentCount: 2, rounds: 2, seatModelIds: [null, null], referee: "unset" };
    await store.saveComposer(record);
    await store.saveSession(await recordFor("A", 100), []);
    await store.clearSessions();
    expect(await store.loadComposer()).toEqual(record);
    expect(JSON.stringify(await store.loadComposer())).not.toContain("Q?");
    await store.resetAll();
    expect(await store.loadComposer()).toBeNull();
    store.close();
  });

  it("redactRecord drops trace events and scrubs every text field", async () => {
    const base = await recordFor("R", 1, "uses plain-secret-key-000111");
    const trace = { ...base.events[0]!, seq: 999, type: "call.delta" as const, cls: "trace" as const };
    const out = redactRecord(
      { ...base, events: [...base.events, trace], lazy: { "0": { ok: false, reason: "plain-secret-key-000111" } } },
      ["plain-secret-key-000111"],
    );
    expect(out.events.some((event) => event.cls === "trace")).toBe(false);
    expect(JSON.stringify(out)).not.toContain("plain-secret-key-000111");
  });
});

const draft = (extra: Partial<ModelDraft> = {}): ModelDraft => ({ label: "GPT", provider: "openai", model: "gpt-x", ...extra });

describe("model library store (db v2)", () => {
  it("opens at version 2; a v1 database upgrades in place and keeps its sessions and config", async () => {
    expect(DB_VERSION).toBe(3);
    const name = `db-upgrade-${(counter += 1)}`;
    const old = await openDB(name, 1, {
      upgrade(upgrade) {
        const sessions = upgrade.createObjectStore("sessions", { keyPath: "sid" });
        sessions.createIndex("createdAt", "createdAt");
        upgrade.createObjectStore("settings");
      },
    });
    const sample = await recordFor("OLD", 5, "from v1");
    await old.put("sessions", sample);
    old.close();
    const store = await openSessionStore(name);
    expect((await store.listSessions()).map((item) => item.sid)).toEqual(["OLD"]);
    expect(await store.listModels()).toEqual([]);
    await store.putModel(createModelEntry(draft(), { now: 10 }));
    expect(await store.listModels()).toHaveLength(1);
    store.close();
  });

  it("puts, lists oldest first, replaces by id, deletes and clears", async () => {
    const store = await fresh();
    const a = createModelEntry(draft({ model: "a" }), { now: 300 });
    const b = createModelEntry(draft({ model: "b" }), { now: 100 });
    await store.putModel(a);
    await store.putModels([b]);
    expect((await store.listModels()).map((m) => m.model)).toEqual(["b", "a"]);
    await store.putModel({ ...a, label: "Renamed", updatedAt: 400 });
    expect((await store.listModels()).find((m) => m.id === a.id)?.label).toBe("Renamed");
    expect(await store.listModels()).toHaveLength(2);
    await store.deleteModel(b.id);
    expect((await store.listModels()).map((m) => m.model)).toEqual(["a"]);
    await store.clearModels();
    expect(await store.listModels()).toEqual([]);
    store.close();
  });

  it("clears the sessions alone, and resets everything the app keeps", async () => {
    const store = await fresh();
    await store.saveSession(await recordFor("A", 100), []);
    await store.putModel(createModelEntry(draft(), { now: 10 }));
    await store.saveConfig(testConfig({ seats: { provider: "gemini", model: "typed" } }));
    expect(await store.loadConfig()).not.toBeNull();
    await store.clearSessions();
    expect(await store.listSessions()).toEqual([]);
    expect(await store.listModels()).toHaveLength(1);
    await store.saveSession(await recordFor("B", 200), []);
    await store.resetAll();
    expect(await store.listSessions()).toEqual([]);
    expect(await store.listModels()).toEqual([]);
    expect(await store.loadConfig()).toBeNull();
    store.close();
  });

  it("holds 30 models: the 31st is refused, a replacement is not, a batch is all or nothing", async () => {
    const store = await fresh();
    const entries = Array.from({ length: MODEL_LIMIT }, (_, i) => createModelEntry(draft({ model: `m${i}` }), { now: i }));
    await store.putModels(entries);
    await expect(store.putModel(createModelEntry(draft({ model: "extra" }), { now: 99 }))).rejects.toBeInstanceOf(ModelLimitError);
    await store.putModel({ ...entries[0]!, label: "Still fine" });
    await store.deleteModel(entries[1]!.id);
    await expect(
      store.putModels([createModelEntry(draft({ model: "x" }), { now: 98 }), createModelEntry(draft({ model: "y" }), { now: 97 })]),
    ).rejects.toBeInstanceOf(ModelLimitError);
    expect(await store.listModels()).toHaveLength(MODEL_LIMIT - 1);
    store.close();
  });

  it("a model with a secret, or one that breaks the rules, never reaches the disk", async () => {
    const store = await fresh();
    const good = createModelEntry(draft(), { now: 1 });
    await expect(store.putModel({ ...good, label: "sk-test-0000-abcdefgh" })).rejects.toThrow("invalid model");
    await expect(store.putModel({ ...good, apiKey: "sk-test-0000-abcdefgh" } as never)).rejects.toThrow("invalid model");
    await expect(store.putModel({ ...good, baseUrl: "http://example.com/v1" })).rejects.toThrow("invalid model");
    await expect(store.putModels([good, { ...good, id: "m-two", keyRef: "wrong" }])).rejects.toThrow("invalid model");
    expect(await store.listModels()).toEqual([]);
    store.close();
  });

  it("an unreadable stored record is left out of the list", async () => {
    const name = `db-corrupt-${(counter += 1)}`;
    const store = await openSessionStore(name);
    await store.putModel(createModelEntry(draft(), { now: 1 }));
    store.close();
    const raw = await openDB(name, DB_VERSION);
    await raw.put("models", { id: "m-bad", createdAt: 2, label: 5 });
    raw.close();
    const again = await openSessionStore(name);
    expect((await again.listModels()).map((m) => m.model)).toEqual(["gpt-x"]);
    again.close();
  });

  it("migrates an old config once: a model per distinct (provider, model), then never again", async () => {
    const store = await fresh();
    await store.saveConfig(
      testConfig({
        seats: [
          { provider: "openai", model: "gpt-x" },
          { provider: "anthropic", model: "claude-y" },
          { provider: "openai", model: "gpt-x" },
        ],
        referee: { provider: "openai", model: "gpt-x" },
      }),
    );
    const made = await store.migrateLegacyConfig(1000);
    expect(made.map((m) => [m.label, m.provider, m.keyRef])).toEqual([
      ["gpt-x", "openai", "openai"],
      ["claude-y", "anthropic", "anthropic"],
    ]);
    expect((await store.listModels()).map((m) => m.model)).toEqual(["gpt-x", "claude-y"]);
    expect(await store.migrateLegacyConfig(2000)).toEqual([]);
    await store.deleteModel(made[0]!.id);
    expect(await store.migrateLegacyConfig(3000)).toEqual([]);
    expect(await store.listModels()).toHaveLength(1);
    // The old config is left as it was.
    expect(await store.loadConfig()).not.toBeNull();
    store.close();
  });

  it("a stored config with a proxied preset (AGE-57) is not run, but its other profiles still migrate", async () => {
    const name = `db-proxied-${(counter += 1)}`;
    const store = await openSessionStore(name);
    store.close();
    const raw = await openDB(name, DB_VERSION);
    await raw.put(
      "settings",
      {
        version: 1,
        profiles: [
          { id: "seat-1", kind: "http", provider: "openai", model: "gpt-x", baseUrl: "https://proxy.example/v1" },
          { id: "seat-2", kind: "http", provider: "anthropic", model: "claude-y" },
        ],
        defaults: { seats: ["seat-1", "seat-2"], rounds: 2, lang: "en" },
        referee: { profileId: null, summarizeOverChars: 2400 },
      },
      "config",
    );
    raw.close();
    const again = await openSessionStore(name);
    expect(await again.loadConfig()).toBeNull();
    const made = await again.migrateLegacyConfig(1000);
    expect(made.map((m) => [m.provider, m.model, m.keyRef])).toEqual([["anthropic", "claude-y", "anthropic"]]);
    again.close();
  });

  it("with no config, migration still marks itself done; a corrupt config makes nothing", async () => {
    const empty = await fresh();
    expect(await empty.migrateLegacyConfig()).toEqual([]);
    await empty.saveConfig(testConfig());
    expect(await empty.migrateLegacyConfig()).toEqual([]);
    empty.close();
    const name = `db-badcfg-${(counter += 1)}`;
    const bad = await openSessionStore(name);
    bad.close();
    const raw = await openDB(name, DB_VERSION);
    await raw.put("settings", { version: 9 }, "config");
    raw.close();
    const again = await openSessionStore(name);
    expect(await again.migrateLegacyConfig()).toEqual([]);
    expect(await again.listModels()).toEqual([]);
    again.close();
  });
});

describe("a database upgrade that involves another tab", () => {
  async function openOldVersion(name: string) {
    return openDB(name, 2, {
      upgrade(db) {
        const sessions = db.createObjectStore("sessions", { keyPath: "sid" });
        sessions.createIndex("createdAt", "createdAt");
        db.createObjectStore("settings");
        const models = db.createObjectStore("models", { keyPath: "id" });
        models.createIndex("createdAt", "createdAt");
      },
    });
  }

  it("reports a blocked upgrade and finishes once the older tab lets go", async () => {
    const name = `db-blocked-${(counter += 1)}`;
    const older = await openOldVersion(name);
    let blocked = 0;
    const opening = openSessionStore(name, { onBlocked: () => (blocked += 1) });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(blocked).toBe(1);
    older.close();
    const store = await opening;
    expect(await store.listCheckpoints()).toEqual([]);
    store.close();
  });

  it("closes this tab's connection when a newer build asks to upgrade", async () => {
    const name = `db-superseded-${(counter += 1)}`;
    let superseded = 0;
    const mine = await openSessionStore(name, { onSuperseded: () => (superseded += 1) });
    const newer = await openDB(name, DB_VERSION + 1, { upgrade() {} });
    expect(superseded).toBe(1);
    await expect(mine.listSessions()).rejects.toBeDefined();
    newer.close();
  });
});
