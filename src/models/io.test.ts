import { describe, expect, it } from "vitest";
import { findSecret } from "@/core/config";
import { exportFileName, exportModelsJson, MODELS_FORMAT, MODELS_IO_LIMITS, parseModelsFile } from "./io.ts";
import { createModelEntry, MODEL_LIMIT, type ModelDraft, type ModelEntry } from "./types.ts";

const NOW = Date.UTC(2026, 10, 27, 8, 0, 0);
const KEY = "sk-test-0000-abcdefgh";
const draft = (extra: Partial<ModelDraft> = {}): ModelDraft => ({ label: "GPT", provider: "openai", model: "gpt-x", ...extra });
const entry = (extra: Partial<ModelDraft> = {}, i = 0): ModelEntry => createModelEntry(draft(extra), { now: NOW + i });
const file = (models: unknown[], extra: Record<string, unknown> = {}) =>
  JSON.stringify({ format: MODELS_FORMAT, version: 1, exportedAt: "2026-11-27T08:00:00.000Z", includesKeys: false, models, ...extra });

describe("exportModelsJson", () => {
  it("is keyless by default: format, version, includesKeys false, no apiKey field, no vault value", () => {
    const models = [
      entry(),
      entry({ label: "Local", provider: "custom", baseUrl: "http://localhost:1234/v1", auth: "none", headerNames: ["X-Tenant"], model: "llama" }, 1),
    ];
    const text = exportModelsJson(models, { secrets: [KEY, "tenant-secret-9"], exportedAt: NOW });
    const doc = JSON.parse(text) as Record<string, unknown>;
    expect(doc).toMatchObject({ format: "agent-council/models", version: 1, includesKeys: false, exportedAt: "2026-11-27T08:00:00.000Z" });
    expect(text).not.toMatch(/apiKey|api_key|token|secret/i);
    expect(text).not.toContain(KEY);
    expect(findSecret(doc)).toBeNull();
    const rows = doc.models as Array<Record<string, unknown>>;
    expect(rows).toHaveLength(2);
    // Ids, vault slots, timestamps and test results stay home.
    for (const row of rows) expect(Object.keys(row)).not.toEqual(expect.arrayContaining(["id"]));
    expect(rows[0]).toEqual({ label: "GPT", provider: "openai", model: "gpt-x" });
    expect(rows[1]).toEqual({
      label: "Local", provider: "custom", model: "llama", baseUrl: "http://localhost:1234/v1", auth: "none", headerNames: ["X-Tenant"],
    });
  });

  it("a stored secret that slipped into a label is scrubbed from the file, not exported", () => {
    const sneaky = { ...entry(), label: `uses ${"plain-key-without-prefix-1234"}` };
    const text = exportModelsJson([sneaky], { secrets: ["plain-key-without-prefix-1234"] });
    expect(text).not.toContain("plain-key-without-prefix-1234");
  });

  it("refuses to write a file that still looks like it holds a secret", () => {
    const sneaky = { ...entry(), label: `uses ${KEY}x` };
    // The shape pattern masks it first, so the file is clean and exported.
    expect(exportModelsJson([sneaky])).not.toContain(KEY);
    const unmasked = { ...entry(), model: "Bearer abcdefghijklmnop" };
    expect(exportModelsJson([unmasked])).not.toContain("abcdefghijklmnop");
  });

  it("file names carry the local date", () => {
    expect(exportFileName(new Date(2026, 10, 7))).toBe("agent-council-models-20261107.json");
  });
});

describe("parseModelsFile", () => {
  it("round-trips an export", () => {
    const models = [entry(), entry({ provider: "ollama", model: "llama3", label: "Llama" }, 1)];
    const result = parseModelsFile(exportModelsJson(models));
    expect(result).toMatchObject({ ok: true, invalid: 0, duplicates: 0 });
    expect(result.ok && result.models.map((m) => m.model)).toEqual(["gpt-x", "llama3"]);
  });

  it("refuses a file with a secret-bearing field, and says why", () => {
    for (const row of [
      { ...draft(), apiKey: KEY },
      { ...draft(), api_key: "x" },
      { ...draft(), token: "x" },
      { ...draft(), authorization: "Bearer abcdefghijkl" },
    ]) {
      expect(parseModelsFile(file([row])), JSON.stringify(row)).toMatchObject({ ok: false, code: "hasSecrets" });
    }
  });

  it("refuses a key-shaped value anywhere, and includesKeys: true", () => {
    expect(parseModelsFile(file([draft({ label: KEY })]))).toMatchObject({ ok: false, code: "hasSecrets" });
    expect(parseModelsFile(file([draft()], { note: KEY }))).toMatchObject({ ok: false, code: "hasSecrets" });
    expect(parseModelsFile(file([draft()], { includesKeys: true }))).toMatchObject({ ok: false, code: "hasSecrets" });
    const missing = JSON.parse(file([draft()])) as Record<string, unknown>;
    delete missing.includesKeys;
    expect(parseModelsFile(JSON.stringify(missing))).toMatchObject({ ok: false, code: "hasSecrets" });
  });

  it("refuses a file that is too large, not JSON, the wrong format or version, or empty", () => {
    expect(parseModelsFile("x".repeat(MODELS_IO_LIMITS.maxFileBytes + 1))).toEqual({ ok: false, code: "tooLarge" });
    expect(parseModelsFile("é".repeat(MODELS_IO_LIMITS.maxFileBytes / 2 + 1))).toEqual({ ok: false, code: "tooLarge" });
    expect(parseModelsFile("{nope")).toEqual({ ok: false, code: "invalidJson" });
    expect(parseModelsFile("[]")).toEqual({ ok: false, code: "wrongFormat" });
    expect(parseModelsFile(JSON.stringify({ format: "agent-arena/models", version: 1, models: [] }))).toEqual({ ok: false, code: "wrongFormat" });
    expect(parseModelsFile(file([draft()], { version: 2 }))).toEqual({ ok: false, code: "unsupportedVersion" });
    expect(parseModelsFile(file([]))).toEqual({ ok: false, code: "empty" });
    expect(parseModelsFile(file([{ nope: 1 }]))).toEqual({ ok: false, code: "empty" });
    expect(parseModelsFile(JSON.stringify({ format: MODELS_FORMAT, version: 1, includesKeys: false }))).toEqual({ ok: false, code: "empty" });
  });

  it("caps the count in a file and in the library", () => {
    const many = Array.from({ length: MODEL_LIMIT + 1 }, (_, i) => draft({ model: `m${i}` }));
    expect(parseModelsFile(file(many))).toEqual({ ok: false, code: "tooMany" });
    const existing = Array.from({ length: MODEL_LIMIT - 1 }, (_, i) => entry({ model: `e${i}` }, i));
    expect(parseModelsFile(file([draft({ model: "a" }), draft({ model: "b" })]), { existing })).toEqual({ ok: false, code: "tooManyTotal" });
    expect(parseModelsFile(file([draft({ model: "a" })]), { existing })).toMatchObject({ ok: true });
  });

  it("counts invalid rows and de-duplicates against the library and within the file", () => {
    const existing = [entry({ model: "have" })];
    const result = parseModelsFile(
      file([
        draft({ model: "have" }),
        draft({ model: "new" }),
        draft({ model: "new" }),
        { ...draft({ model: "bad" }), baseUrl: "http://example.com/v1" },
        draft({ provider: "openai", model: "new", baseUrl: "https://api.openai.com/v1/" }),
      ]),
      { existing },
    );
    expect(result).toMatchObject({ ok: true, invalid: 1, duplicates: 3 });
    expect(result.ok && result.models.map((m) => m.model)).toEqual(["new"]);
  });

  it("a preset row that names a foreign URL, and an Ollama row that is remote or has headers, are invalid", () => {
    const evil = "https://evil.example/v1";
    const result = parseModelsFile(
      file([
        { label: "x", provider: "openai", model: "a", baseUrl: evil },
        { label: "x", provider: "ollama", model: "a", baseUrl: evil },
        { label: "x", provider: "ollama", model: "b", headerNames: ["X-Tenant"] },
        { label: "x", provider: "ollama", model: "c", baseUrl: "http://localhost:11434/v1" },
        { label: "x", provider: "custom", model: "d", baseUrl: evil },
      ]),
    );
    expect(result).toMatchObject({ ok: true, invalid: 3, duplicates: 0 });
    expect(result.ok && result.models.map((m) => m.model)).toEqual(["c", "d"]);
    expect(parseModelsFile(file([{ label: "x", provider: "openai", model: "a", baseUrl: evil }]))).toEqual({ ok: false, code: "empty" });
  });

  it("a file of only duplicates is a valid parse with nothing to add; an https-less custom URL is invalid", () => {
    const existing = [entry({ model: "have" })];
    expect(parseModelsFile(file([draft({ model: "have" })]), { existing })).toMatchObject({ ok: true, models: [], duplicates: 1 });
    expect(parseModelsFile(file([draft({ provider: "custom", baseUrl: "http://example.com" })]))).toEqual({ ok: false, code: "empty" });
  });
});
