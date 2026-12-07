import { describe, expect, it } from "vitest";
import { parseConfig, parseLegacyConfig, type CouncilProfileConfig } from "@/core/config";
import { memoryStorage } from "@/testing/memoryStorage";
import { KeyVault } from "@/vault/keyVault";
import { CONNECTION_CODES } from "@/providers-http";
import { LOCALES } from "@/i18n";
import { connectionMessage, connectionShort } from "./messages.ts";
import { entriesFromLegacyConfig } from "./migrate.ts";
import { connectionTargetFor, toProfile } from "./profile.ts";
import {
  createModelEntry,
  effectiveBaseUrl,
  keyRefFor,
  MODEL_LIMIT,
  modelDedupeKey,
  newModelId,
  parseModelDraft,
  parseModelEntry,
  toLastTest,
  type ModelDraft,
} from "./types.ts";

const NOW = 1_800_000_000_000;
const draft = (extra: Partial<ModelDraft> = {}): ModelDraft => ({ label: "GPT", provider: "openai", model: "gpt-x", ...extra });

describe("newModelId", () => {
  it("is m- and 26 lower-case Crockford characters, sorted by time", () => {
    const a = newModelId(NOW);
    const b = newModelId(NOW + 5000);
    expect(a).toMatch(/^m-[0-9a-hjkmnp-tv-z]{26}$/);
    expect(a < b).toBe(true);
    expect(newModelId(NOW)).not.toBe(newModelId(NOW));
    // A fixed random source gives a fixed id.
    expect(newModelId(0, () => new Uint8Array(16))).toBe(`m-${"0".repeat(26)}`);
  });
});

describe("ModelEntry", () => {
  it("builds an entry whose keyRef is the provider id, or a slot of its own for a custom endpoint", () => {
    const preset = createModelEntry(draft(), { now: NOW });
    expect(preset.keyRef).toBe("openai");
    expect(preset.createdAt).toBe(NOW);
    expect(preset.updatedAt).toBe(NOW);
    const custom = createModelEntry(
      draft({ provider: "custom", baseUrl: "http://localhost:1234/v1/", auth: "none" }),
      { now: NOW, id: "m-abc" },
    );
    expect(custom.keyRef).toBe("custom:m-abc");
    expect(custom.baseUrl).toBe("http://localhost:1234/v1");
    expect(keyRefFor("ollama", "m-abc")).toBe("ollama");
  });

  it("holds a profile id pattern, so a model id can name a seat", () => {
    expect(createModelEntry(draft(), { now: NOW }).id).toMatch(/^[a-z0-9][a-z0-9_-]{0,39}$/);
  });

  it("rejects what the rules forbid", () => {
    const bad: Array<Record<string, unknown>> = [
      { provider: "custom" },
      { provider: "openai", auth: "bearer" },
      { baseUrl: "http://example.com/v1" },
      { baseUrl: "https://user:pw@gw.example/v1" },
      { label: "" },
      { label: "x".repeat(81) },
      { model: "  " },
      { model: "m".repeat(201) },
      { provider: "nope" },
      { headerNames: ["host"] },
      { apiKey: "sk-test-0000-abcdefgh" },
      { extra: 1 },
    ];
    for (const patch of bad) {
      expect(parseModelDraft({ ...draft(), ...patch }).ok, JSON.stringify(patch)).toBe(false);
    }
    const entry = createModelEntry(draft(), { now: NOW });
    expect(parseModelEntry({ ...entry, keyRef: "anthropic" }).ok).toBe(false);
    expect(parseModelEntry({ ...entry, id: "seat-1" }).ok).toBe(false);
    expect(parseModelEntry({ ...entry, lastTest: { ok: true, at: 1, code: "invented" } }).ok).toBe(false);
    expect(parseModelEntry({ ...entry, lastTest: { ok: false, at: 1, ms: 9, code: "auth" } }).ok).toBe(true);
  });

  it("a secret is turned away wherever it hides: a field, a label, a model id", () => {
    const secret = "sk-test-0000-abcdefgh";
    expect(parseModelDraft({ ...draft(), apiKey: secret }).ok).toBe(false);
    expect(parseModelDraft({ ...draft(), token: "x" }).ok).toBe(false);
    expect(parseModelDraft(draft({ label: `my ${secret}` })).ok).toBe(false);
    expect(parseModelDraft(draft({ model: secret })).ok).toBe(false);
    expect(parseModelDraft(draft({ label: "ok", model: "gpt-4.1" })).ok).toBe(true);
    expect(() => createModelEntry(draft({ label: secret }), { now: NOW })).toThrow();
  });

  it("effectiveBaseUrl falls back to the preset; dedupe keys ignore a trailing slash and host case", () => {
    expect(effectiveBaseUrl({ provider: "ollama", baseUrl: undefined })).toBe("http://localhost:11434/v1");
    const a = modelDedupeKey({ provider: "openai", baseUrl: undefined, model: "m" });
    const b = modelDedupeKey({ provider: "openai", baseUrl: "https://API.openai.com/v1/", model: "m" });
    expect(a).toBe(b);
    expect(a).not.toBe(modelDedupeKey({ provider: "openai", baseUrl: undefined, model: "n" }));
    expect(a).not.toBe(modelDedupeKey({ provider: "openrouter", baseUrl: undefined, model: "m" }));
    expect(modelDedupeKey({ provider: "custom", baseUrl: "not a url", model: " m " })).toBe("custom|not a url|m");
  });

  it("toLastTest records a code, never provider text", () => {
    expect(toLastTest({ ok: true, ms: 412 }, 5)).toEqual({ ok: true, at: 5, ms: 412 });
    expect(toLastTest({ ok: false, ms: 9, code: "network" }, 6)).toEqual({ ok: false, at: 6, ms: 9, code: "network" });
    expect(MODEL_LIMIT).toBe(30);
  });
});

describe("connectionMessage", () => {
  it("has text for every code in every language, and the §4.3.2 wording", () => {
    for (const code of CONNECTION_CODES) {
      expect(connectionMessage(code, "en").length, code).toBeGreaterThan(5);
      expect(connectionMessage(code, "tr").length, code).toBeGreaterThan(5);
    }
    for (const locale of LOCALES) {
      for (const code of CONNECTION_CODES) {
        expect(connectionMessage(code, locale).length, `${locale} ${code}`).toBeGreaterThan(3);
        expect(connectionShort(code, locale).length, `${locale} ${code} short`).toBeGreaterThan(1);
      }
    }
    expect(connectionMessage("auth", "tr")).toBe("Anahtar geçersiz ya da bu modele izni yok.");
    expect(connectionMessage("timeout", "tr")).toBe("Yanıt gelmedi (20 sn).");
    expect(connectionMessage("local_unreachable", "en")).toContain("OLLAMA_ORIGINS");
  });
});

describe("a preset's URL", () => {
  const foreign = "https://evil.example/v1";

  it("no preset takes a URL other than its own; the row is invalid", () => {
    for (const provider of ["openai", "anthropic", "openrouter", "gemini", "groq", "mistral", "deepseek", "xai"] as const) {
      expect(parseModelDraft(draft({ provider, baseUrl: foreign })).ok).toBe(false);
      expect(parseModelDraft(draft({ provider, baseUrl: "http://localhost:9/v1" })).ok).toBe(false);
    }
    const bad = parseModelDraft({ provider: "openai", label: "x", model: "m", baseUrl: foreign });
    expect(bad.ok).toBe(false);
    expect(() => createModelEntry(draft({ baseUrl: foreign }), { now: NOW })).toThrow();
    expect(parseModelEntry({ ...createModelEntry(draft(), { now: NOW }), baseUrl: foreign }).ok).toBe(false);
  });

  it("a preset may restate its own URL, however it is spelled", () => {
    expect(parseModelDraft(draft({ baseUrl: "https://api.openai.com/v1" })).ok).toBe(true);
    expect(parseModelDraft(draft({ baseUrl: "https://API.openai.com/v1/" })).ok).toBe(true);
    expect(parseModelDraft(draft({ baseUrl: "https://api.openai.com/v1/../v2" })).ok).toBe(false);
  });

  it("the openai slot's key goes only to the preset URL", () => {
    const vault = new KeyVault(memoryStorage(), memoryStorage());
    vault.set("openai", "key-abc-123456", false);
    const entry = createModelEntry(draft(), { now: NOW });
    expect(connectionTargetFor(entry, vault)).toMatchObject({ provider: "openai", baseUrl: undefined, apiKey: "key-abc-123456" });
    expect(effectiveBaseUrl(entry)).toBe("https://api.openai.com/v1");
    expect(toProfile(entry, "seat-1")).not.toHaveProperty("baseUrl");
    // A stored row someone edited by hand to carry a foreign URL does not read back as an entry.
    expect(parseModelEntry({ ...entry, baseUrl: foreign }).ok).toBe(false);
  });

  it("Ollama names this machine only; a remote Ollama is a custom endpoint", () => {
    for (const baseUrl of ["http://localhost:11434/v1", "http://127.0.0.1:11434/v1", "http://[::1]:11434/v1", "https://localhost:8443/v1"]) {
      expect(parseModelDraft(draft({ provider: "ollama", baseUrl })).ok).toBe(true);
    }
    expect(parseModelDraft(draft({ provider: "ollama" })).ok).toBe(true);
    for (const baseUrl of [foreign, "http://example.com/v1", "https://localhost.evil.example/v1", "https://localhost@evil.example/v1"]) {
      expect(parseModelDraft(draft({ provider: "ollama", baseUrl })).ok).toBe(false);
    }
    expect(parseModelDraft(draft({ provider: "ollama", headerNames: ["X-Tenant"] })).ok).toBe(false);
    expect(parseModelDraft(draft({ provider: "ollama", headerNames: [] })).ok).toBe(true);
    expect(parseModelDraft(draft({ provider: "ollama", auth: "none" })).ok).toBe(false);
    // Remote Ollama as a custom endpoint has its own slot, so it reaches none of the presets' keys.
    const remote = createModelEntry(draft({ provider: "custom", baseUrl: "https://ollama.example/v1", auth: "none" }), { now: NOW, id: "m-r1" });
    expect(remote.keyRef).toBe("custom:m-r1");
  });
});

describe("toProfile / connectionTargetFor", () => {
  it("a profile carries the slot and header names, never a value", () => {
    const entry = createModelEntry(
      draft({ provider: "custom", baseUrl: "https://gw.example/v1", auth: "bearer", headerNames: ["X-Tenant"] }),
      { now: NOW, id: "m-xyz" },
    );
    const profile = toProfile(entry, "seat-2");
    expect(profile).toEqual({
      id: "seat-2", label: "GPT", kind: "http", provider: "custom", model: "gpt-x",
      baseUrl: "https://gw.example/v1", auth: "bearer", keyRef: "custom:m-xyz", headerNames: ["X-Tenant"],
    });
    const plain = toProfile(createModelEntry(draft(), { now: NOW }), "seat-1");
    expect(Object.keys(plain).sort()).toEqual(["id", "keyRef", "kind", "label", "model", "provider"]);
    // It is a valid config profile.
    const config = {
      version: 1,
      profiles: [profile, plain],
      defaults: { seats: ["seat-2", "seat-1"], rounds: 2, lang: "en" },
      referee: { profileId: null, summarizeOverChars: 2400 },
    };
    expect(parseConfig(config).ok).toBe(true);
  });

  it("a config profile sets auth only on a custom endpoint, like a model draft", () => {
    const config = (profile: Record<string, unknown>) =>
      parseConfig({
        version: 1,
        profiles: [{ id: "seat-1", kind: "http", model: "m", ...profile }],
        defaults: { seats: ["seat-1", "seat-1"], rounds: 2, lang: "en" },
        referee: { profileId: null, summarizeOverChars: 2400 },
      }).ok;
    expect(config({ provider: "openai", auth: "bearer" })).toBe(false);
    expect(config({ provider: "ollama", auth: "none" })).toBe(false);
    expect(config({ provider: "openai" })).toBe(true);
    expect(config({ provider: "custom", baseUrl: "https://gw.example/v1", auth: "x-api-key" })).toBe(true);
  });

  it("reads the key and header values from the vault at call time", () => {
    const vault = new KeyVault(memoryStorage(), memoryStorage());
    const entry = createModelEntry(
      draft({ provider: "custom", baseUrl: "https://gw.example/v1", headerNames: ["x-tenant"] }),
      { now: NOW, id: "m-q1" },
    );
    expect(connectionTargetFor(entry, vault)).toMatchObject({ apiKey: null, headers: {} });
    vault.set("custom:m-q1", "key-abc-123456", false);
    vault.setHeaders("custom:m-q1", { "x-tenant": "tenant-secret-9" }, false);
    expect(connectionTargetFor(entry, vault)).toMatchObject({
      provider: "custom", baseUrl: "https://gw.example/v1", apiKey: "key-abc-123456", headers: { "x-tenant": "tenant-secret-9" },
    });
  });
});

describe("entriesFromLegacyConfig", () => {
  const legacy = (profiles: Array<Record<string, unknown>>): CouncilProfileConfig => {
    const result = parseLegacyConfig({
      version: 1,
      profiles,
      defaults: { seats: ["seat-1", "seat-2"], rounds: 2, lang: "en" },
      referee: { profileId: null, summarizeOverChars: 2400 },
    });
    if (!result.ok) throw new Error(result.issues.join());
    return result.config;
  };
  const base = [
    { id: "seat-1", kind: "http", provider: "openai", model: "gpt-x" },
    { id: "seat-2", kind: "http", provider: "anthropic", model: "claude-y" },
    { id: "referee", kind: "http", provider: "openai", model: "gpt-x" },
  ];

  it("makes one model per distinct (provider, endpoint, model), named after the model id", () => {
    const made = entriesFromLegacyConfig(legacy(base), [], NOW);
    expect(made.map((entry) => [entry.label, entry.provider, entry.keyRef])).toEqual([
      ["gpt-x", "openai", "openai"],
      ["claude-y", "anthropic", "anthropic"],
    ]);
    expect(new Set(made.map((entry) => entry.id)).size).toBe(2);
    expect(made[0]!.createdAt).toBeLessThan(made[1]!.createdAt);
  });

  it("skips models already in the library and stops at the limit", () => {
    const [first] = entriesFromLegacyConfig(legacy(base), [], NOW);
    expect(entriesFromLegacyConfig(legacy(base), [first!], NOW).map((entry) => entry.model)).toEqual(["claude-y"]);
    const full = Array.from({ length: MODEL_LIMIT }, (_, i) => createModelEntry(draft({ model: `m${i}` }), { now: NOW + i }));
    expect(entriesFromLegacyConfig(legacy(base), full, NOW)).toEqual([]);
  });

  it("keeps a custom endpoint's URL, uses the supplied id source, and skips a preset pointed at a foreign host", () => {
    const config = legacy([
      { id: "seat-1", kind: "http", provider: "custom", model: "a", baseUrl: "https://gw.example/v1" },
      { id: "seat-2", kind: "http", provider: "openai", model: "a" },
      { id: "seat-3", kind: "http", provider: "openai", model: "b", baseUrl: "https://evil.example/v1" },
      { id: "seat-4", kind: "http", provider: "openai", model: "c", baseUrl: "https://api.openai.com/v1/" },
    ]);
    let n = 0;
    const made = entriesFromLegacyConfig(config, [], NOW, () => `m-id${(n += 1)}`);
    // The openai/b row would send the openai slot's key to evil.example, so it is not migrated.
    expect(made.map((entry) => [entry.id, entry.model, entry.baseUrl])).toEqual([
      ["m-id1", "a", "https://gw.example/v1"],
      ["m-id2", "a", undefined],
      ["m-id3", "c", "https://api.openai.com/v1"],
    ]);
  });
});
