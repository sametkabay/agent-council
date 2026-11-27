import { describe, expect, it } from "vitest";
import { MODEL_LIMIT as LIMIT, createModelEntry, type ModelDraft, type ModelEntry } from "./types.ts";
import { ModelLimitError } from "@/storage/db";
import { memoryStorage } from "@/testing/memoryStorage";
import { KeyVault } from "@/vault/keyVault";
import { exportModelsJson } from "./io.ts";
import {
  createMemoryModelsPort,
  exportModelsFile,
  importModelsText,
  keyState,
  keyUsers,
  recordTest,
  rememberedKeyCount,
  removeModel,
  restoreModel,
  saveModel,
  sharedKeyCount,
} from "./library.ts";
import { connectionShort } from "./messages.ts";
import { CONNECTION_CODES } from "@/providers-http";

const KEY = "opaque-library-key-91ac7e20";
const HEADER = "opaque-library-header-3b6d18f5";
const draft = (extra: Partial<ModelDraft> = {}): ModelDraft => ({ label: "GPT", provider: "openai", model: "gpt-x", ...extra });
const custom = (extra: Partial<ModelDraft> = {}): ModelDraft =>
  draft({ label: "Gateway", provider: "custom", model: "llama", baseUrl: "https://gw.example/v1", auth: "bearer", ...extra });

function setup() {
  const session = memoryStorage();
  const local = memoryStorage();
  return { session, local, vault: new KeyVault(session, local), port: createMemoryModelsPort() };
}

describe("memory models port", () => {
  it("lists oldest first, replaces by id, deletes, clears", async () => {
    const { port } = setup();
    const a = createModelEntry(draft({ model: "a" }), { now: 300 });
    const b = createModelEntry(draft({ model: "b" }), { now: 100 });
    await port.putModel(a);
    await port.putModels([b]);
    expect((await port.listModels()).map((m) => m.model)).toEqual(["b", "a"]);
    await port.putModel({ ...a, label: "Renamed" });
    expect((await port.listModels()).find((m) => m.id === a.id)?.label).toBe("Renamed");
    await port.deleteModel(b.id);
    expect(await port.listModels()).toHaveLength(1);
    await port.clearModels();
    expect(await port.listModels()).toEqual([]);
  });

  it("holds 30, refuses the 31st and a batch that would pass it, and refuses an invalid entry", async () => {
    const { port } = setup();
    const entries = Array.from({ length: LIMIT }, (_, i) => createModelEntry(draft({ model: `m${i}` }), { now: i }));
    await port.putModels(entries);
    await expect(port.putModel(createModelEntry(draft({ model: "x" }), { now: 99 }))).rejects.toBeInstanceOf(ModelLimitError);
    await port.putModel({ ...entries[0]!, label: "still fine" });
    expect(await port.listModels()).toHaveLength(LIMIT);
    await expect(port.putModel({ ...entries[0]!, baseUrl: "http://example.com/v1" })).rejects.toThrow(/invalid model/);
  });
});

describe("key state and sharing", () => {
  it("tells a row's key apart: none, missing, this tab, this device", () => {
    const { vault } = setup();
    const gpt = createModelEntry(draft(), { now: 1 });
    const local = createModelEntry({ label: "L", provider: "ollama", model: "llama" }, { now: 2 });
    expect(keyState(local, vault)).toBe("none");
    expect(keyState(gpt, vault)).toBe("missing");
    vault.set("openai", KEY, false);
    expect(keyState(gpt, vault)).toBe("session");
    vault.set("openai", KEY, true);
    expect(keyState(gpt, vault)).toBe("device");
    expect(rememberedKeyCount(vault)).toBe(1);
    vault.set("anthropic", KEY, false);
    expect(rememberedKeyCount(vault)).toBe(1);
  });

  it("a custom endpoint with auth none needs no key even if its provider usually does", () => {
    const { vault } = setup();
    const gateway = createModelEntry(custom({ auth: "none" }), { now: 1, id: "m-g" });
    expect(keyState(gateway, vault)).toBe("none");
  });

  it("counts the models that share a key, apart from the one being saved", () => {
    const a = createModelEntry(draft({ model: "a" }), { now: 1 });
    const b = createModelEntry(draft({ model: "b" }), { now: 2 });
    const c = createModelEntry({ label: "A", provider: "anthropic", model: "c" }, { now: 3 });
    const own = createModelEntry(custom(), { now: 4, id: "m-own" });
    const all = [a, b, c, own];
    expect(keyUsers(all, "openai").map((m) => m.model)).toEqual(["a", "b"]);
    expect(sharedKeyCount(all, "openai")).toBe(2);
    expect(sharedKeyCount(all, "openai", a.id)).toBe(1);
    expect(sharedKeyCount(all, "custom:m-own", own.id)).toBe(0);
  });
});

describe("saveModel", () => {
  it("adds a preset model and puts the typed key in the shared slot, only in this tab unless asked", async () => {
    const { port, vault, local } = setup();
    const entry = await saveModel(port, vault, { draft: draft(), apiKey: ` ${KEY} `, remember: false, now: 50 });
    expect(entry.keyRef).toBe("openai");
    expect(vault.get("openai")).toBe(KEY);
    expect(local.dump()).not.toContain(KEY);
    expect(await port.listModels()).toEqual([entry]);
    // A second model of the same provider asks for nothing and leaves the key alone.
    const second = await saveModel(port, vault, { draft: draft({ model: "gpt-y" }), remember: false, now: 51 });
    expect(second.keyRef).toBe("openai");
    expect(vault.get("openai")).toBe(KEY);
    // A typed key replaces the shared one for every model of the provider, and can be remembered.
    await saveModel(port, vault, { draft: draft({ model: "gpt-y" }), existing: second, apiKey: "opaque-new-key-aa11bb22", remember: true, now: 52 });
    expect(vault.get("openai")).toBe("opaque-new-key-aa11bb22");
    expect(keyState(entry, vault)).toBe("device");
  });

  it("edits in place: id, key slot and creation time stay, the rest follows the draft", async () => {
    const { port, vault } = setup();
    const entry = await saveModel(port, vault, { draft: draft(), apiKey: KEY, remember: false, now: 10 });
    const edited = await saveModel(port, vault, {
      draft: draft({ label: "Renamed", model: "gpt-z" }),
      existing: entry,
      remember: false,
      lastTest: { ok: true, at: 5, ms: 40 },
      now: 20,
    });
    expect(edited).toMatchObject({ id: entry.id, keyRef: "openai", createdAt: 10, updatedAt: 20, label: "Renamed", model: "gpt-z", lastTest: { ok: true, ms: 40 } });
    const dropped = await saveModel(port, vault, { draft: draft({ model: "gpt-z" }), existing: edited, remember: false, now: 30 });
    expect(dropped.lastTest).toBeUndefined();
    await expect(saveModel(port, vault, { draft: { ...draft(), model: " " }, existing: dropped, remember: false })).rejects.toThrow();
  });

  it("a custom endpoint gets a slot of its own, with its header values; a copy starts from its source", async () => {
    const { port, vault } = setup();
    const source = await saveModel(port, vault, {
      draft: custom({ headerNames: ["X-Tenant"] }),
      apiKey: KEY,
      remember: true,
      headerValues: { "X-Tenant": HEADER },
      now: 1,
    });
    expect(source.keyRef).toBe(`custom:${source.id}`);
    expect(vault.get(source.keyRef)).toBe(KEY);
    expect(vault.getHeaders(source.keyRef, ["X-Tenant"])).toEqual({ "X-Tenant": HEADER });
    expect(vault.isRemembered(source.keyRef)).toBe(true);

    const copy = await saveModel(port, vault, {
      draft: custom({ model: "llama-2", headerNames: ["X-Tenant"] }),
      remember: false,
      copyKeyFrom: source.keyRef,
      now: 2,
    });
    expect(copy.keyRef).not.toBe(source.keyRef);
    expect(vault.get(copy.keyRef)).toBe(KEY);
    expect(vault.getHeaders(copy.keyRef, ["X-Tenant"])).toEqual({ "X-Tenant": HEADER });
    // The two slots are independent from here on.
    vault.set(copy.keyRef, "opaque-other-0d9e8f7a", false);
    expect(vault.get(source.keyRef)).toBe(KEY);
  });

  it("editing a custom endpoint replaces its header values, and auth none drops the key", async () => {
    const { port, vault } = setup();
    const entry = await saveModel(port, vault, { draft: custom({ headerNames: ["X-A"] }), apiKey: KEY, remember: false, headerValues: { "X-A": HEADER }, now: 1 });
    const next = await saveModel(port, vault, { draft: custom({ headerNames: ["X-B"] }), existing: entry, remember: false, headerValues: { "X-B": "opaque-b-7788aabb" }, now: 2 });
    expect(vault.getHeaders(next.keyRef, ["X-A", "X-B"])).toEqual({ "X-B": "opaque-b-7788aabb" });
    expect(vault.get(next.keyRef)).toBe(KEY);
    await saveModel(port, vault, { draft: custom({ auth: "none" }), existing: next, remember: false, headerValues: {}, now: 3 });
    expect(vault.get(next.keyRef)).toBeNull();
  });

  it("leaves a custom endpoint's headers alone when none are given, and a key alone when the copy source is itself", async () => {
    const { port, vault } = setup();
    const entry = await saveModel(port, vault, { draft: custom({ headerNames: ["X-A"] }), apiKey: KEY, remember: false, headerValues: { "X-A": HEADER }, now: 1 });
    await saveModel(port, vault, { draft: custom({ label: "Renamed", headerNames: ["X-A"] }), existing: entry, remember: false, copyKeyFrom: entry.keyRef, now: 2 });
    expect(vault.getHeaders(entry.keyRef, ["X-A"])).toEqual({ "X-A": HEADER });
    expect(vault.get(entry.keyRef)).toBe(KEY);
    // Remembered header values stay remembered when the key field is not touched.
    const remembered = await saveModel(port, vault, { draft: custom({ model: "r", headerNames: ["X-A"] }), apiKey: KEY, remember: true, headerValues: { "X-A": HEADER }, now: 3 });
    await saveModel(port, vault, { draft: custom({ model: "r", headerNames: ["X-A"] }), existing: remembered, remember: false, headerValues: { "X-A": HEADER }, now: 4 });
    expect(vault.isRemembered(remembered.keyRef)).toBe(true);
  });

  it("copying without a key in the source copies nothing", async () => {
    const { port, vault } = setup();
    const copy = await saveModel(port, vault, { draft: custom(), remember: false, copyKeyFrom: "custom:m-gone", headerValues: undefined, now: 1 });
    expect(vault.has(copy.keyRef)).toBe(false);
  });

  it("the 31st model is refused before anything reaches the vault", async () => {
    const { port, vault, session } = setup();
    await port.putModels(Array.from({ length: LIMIT }, (_, i) => createModelEntry(draft({ model: `m${i}` }), { now: i })));
    await expect(saveModel(port, vault, { draft: draft({ model: "extra" }), apiKey: KEY, remember: true })).rejects.toBeInstanceOf(ModelLimitError);
    expect(session.dump()).not.toContain(KEY);
    expect(vault.has("openai")).toBe(false);
  });
});

describe("removeModel and restoreModel", () => {
  it("deleting a custom endpoint takes its key and headers with it; undo puts everything back", async () => {
    const { port, vault, session, local } = setup();
    const entry = await saveModel(port, vault, { draft: custom({ headerNames: ["X-A"] }), apiKey: KEY, remember: true, headerValues: { "X-A": HEADER }, now: 1 });
    const removed = await removeModel(port, vault, entry);
    expect(await port.listModels()).toEqual([]);
    expect(session.dump() + local.dump()).not.toContain(KEY);
    expect(session.dump() + local.dump()).not.toContain(HEADER);
    await restoreModel(port, vault, removed);
    expect(await port.listModels()).toEqual([entry]);
    expect(vault.get(entry.keyRef)).toBe(KEY);
    expect(vault.getHeaders(entry.keyRef, ["X-A"])).toEqual({ "X-A": HEADER });
    expect(vault.isRemembered(entry.keyRef)).toBe(true);
  });

  it("deleting a preset model leaves the shared key for the other models", async () => {
    const { port, vault } = setup();
    const a = await saveModel(port, vault, { draft: draft({ model: "a" }), apiKey: KEY, remember: false, now: 1 });
    await saveModel(port, vault, { draft: draft({ model: "b" }), remember: false, now: 2 });
    const removed = await removeModel(port, vault, a);
    expect(vault.get("openai")).toBe(KEY);
    expect(removed.slotCleared).toBe(false);
    await restoreModel(port, vault, removed);
    expect(await port.listModels()).toHaveLength(2);
    expect(vault.get("openai")).toBe(KEY);
  });

  it("undo is refused when the library filled up meanwhile", async () => {
    const { port, vault } = setup();
    const entry = await saveModel(port, vault, { draft: draft(), apiKey: KEY, remember: false, now: 1 });
    const removed = await removeModel(port, vault, entry);
    await port.putModels(Array.from({ length: LIMIT }, (_, i) => createModelEntry(draft({ model: `m${i}` }), { now: 10 + i })));
    await expect(restoreModel(port, vault, removed)).rejects.toBeInstanceOf(ModelLimitError);
  });

  it("a custom endpoint with no key or headers restores without touching the vault", async () => {
    const { port, vault } = setup();
    const entry = await saveModel(port, vault, { draft: custom({ auth: "none" }), remember: false, now: 1 });
    const removed = await removeModel(port, vault, entry);
    await restoreModel(port, vault, removed);
    expect(vault.keyRefs()).toEqual([]);
  });
});

describe("recordTest", () => {
  it("keeps a passed and a failed test on the model; a model deleted meanwhile is left alone", async () => {
    const { port, vault } = setup();
    const entry = await saveModel(port, vault, { draft: draft(), apiKey: KEY, remember: false, now: 1 });
    const ok = await recordTest(port, entry.id, { ok: true, ms: 412, via: "list" }, 1000);
    expect(ok?.lastTest).toEqual({ ok: true, at: 1000, ms: 412 });
    const bad = await recordTest(port, entry.id, { ok: false, ms: 9, code: "network" }, 2000);
    expect(bad?.lastTest).toEqual({ ok: false, at: 2000, ms: 9, code: "network" });
    expect((await port.listModels())[0]?.lastTest?.code).toBe("network");
    await port.deleteModel(entry.id);
    expect(await recordTest(port, entry.id, { ok: true, ms: 1, via: "chat" }, 3000)).toBeNull();
    expect(await port.listModels()).toEqual([]);
  });
});

describe("import and export", () => {
  const file = (models: unknown[]) => JSON.stringify({ format: "agent-council/models", version: 1, exportedAt: "2026-11-27T00:00:00.000Z", includesKeys: false, models });

  it("adds what is new and says what it skipped", async () => {
    const { port } = setup();
    const have = createModelEntry(draft({ model: "have" }), { now: 1 });
    await port.putModel(have);
    const summary = await importModelsText(
      port,
      file([draft({ model: "have" }), draft({ model: "new-a" }), draft({ model: "new-b" }), { nope: 1 }]),
      [have],
      500,
    );
    expect(summary).toEqual({ ok: true, added: 2, duplicates: 1, invalid: 1 });
    expect((await port.listModels()).map((m) => m.model)).toEqual(["have", "new-a", "new-b"]);
  });

  it("a file of only duplicates adds nothing and is not an error; bad files report their code", async () => {
    const { port } = setup();
    const have = createModelEntry(draft({ model: "have" }), { now: 1 });
    await port.putModel(have);
    expect(await importModelsText(port, file([draft({ model: "have" })]), [have])).toEqual({ ok: true, added: 0, duplicates: 1, invalid: 0 });
    expect(await importModelsText(port, "{nope", [have])).toEqual({ ok: false, code: "invalidJson" });
    const secret = await importModelsText(port, file([{ ...draft(), apiKey: "x" }]), [have]);
    expect(secret).toMatchObject({ ok: false, code: "hasSecrets" });
    expect(secret.ok ? "" : secret.detail).toBeTruthy();
  });

  it("a store that fills up between the check and the write reports the limit, any other failure passes through", async () => {
    const { port } = setup();
    const full: typeof port = { ...port, putModels: async () => Promise.reject(new ModelLimitError()) };
    expect(await importModelsText(full, file([draft({ model: "z" })]), [])).toEqual({ ok: false, code: "tooManyTotal" });
    const broken: typeof port = { ...port, putModels: async () => Promise.reject(new Error("disk")) };
    await expect(importModelsText(broken, file([draft({ model: "z" })]), [])).rejects.toThrow("disk");
  });

  it("the export carries no key, no header value, and the file name has the date", () => {
    const { vault } = setup();
    vault.set("openai", KEY, false);
    const entry = createModelEntry(draft(), { now: 1 });
    const gateway = createModelEntry(custom({ headerNames: ["X-A"] }), { now: 2, id: "m-g" });
    vault.setHeaders(gateway.keyRef, { "X-A": HEADER }, false);
    const out = exportModelsFile([entry, gateway], vault, new Date(2026, 10, 27, 9, 0, 0));
    expect(out.name).toBe("agent-council-models-20261127.json");
    expect(out.text).not.toContain(KEY);
    expect(out.text).not.toContain(HEADER);
    expect(out.text).toContain('"includesKeys": false');
    expect(out.text).toBe(exportModelsJson([entry, gateway], { exportedAt: new Date(2026, 10, 27, 9).getTime() }));
  });
});

describe("connectionShort", () => {
  it("has a short word in both languages for every code", () => {
    for (const code of CONNECTION_CODES) {
      for (const locale of ["en", "tr"] as const) expect(connectionShort(code, locale).trim()).not.toBe("");
    }
  });
});

describe("types used here", () => {
  it("ModelEntry stays a plain object with no secret fields", () => {
    const entry: ModelEntry = createModelEntry(draft(), { now: 1 });
    expect(Object.keys(entry).sort()).toEqual(["createdAt", "id", "keyRef", "label", "model", "provider", "updatedAt"]);
  });
});
