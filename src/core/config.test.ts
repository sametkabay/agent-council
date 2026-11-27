import { describe, expect, it } from "vitest";
import {
  findSecret,
  isAllowedBaseUrl,
  normalizeBaseUrl,
  parseConfig,
  PROVIDER_IDS,
  toCouncilConfig,
  type CouncilProfileConfig,
} from "./config.ts";

function valid(): Record<string, unknown> {
  return {
    version: 1,
    profiles: [
      { id: "seat-1", kind: "http", provider: "openai", model: "m1" },
      { id: "seat-2", kind: "http", provider: "anthropic", model: "m2", label: "Two" },
      { id: "referee", kind: "http", provider: "gemini", model: "m3" },
    ],
    defaults: { seats: ["seat-1", "seat-2"], rounds: 2, lang: "en" },
    referee: { profileId: "referee", summarizeOverChars: 2400 },
  };
}

function issuesOf(raw: unknown): string[] {
  const result = parseConfig(raw);
  if (result.ok) throw new Error("expected the config to be rejected");
  return result.issues;
}

describe("agent-council/config@1", () => {
  it("accepts a complete config and maps it to an engine config", () => {
    const result = parseConfig(valid());
    expect(result.ok).toBe(true);
    const config = (result as { config: CouncilProfileConfig }).config;
    expect(toCouncilConfig(config, "Q?", 7)).toEqual({
      question: "Q?",
      agentCount: 2,
      rounds: 2,
      seed: 7,
      hakemProfileId: "referee",
      summarizeOverChars: 2400,
    });
  });

  it("'no referee' is an explicit null, and it reaches the engine as null", () => {
    const raw = { ...valid(), referee: { profileId: null, summarizeOverChars: 2400 } };
    const result = parseConfig(raw);
    expect(result.ok && toCouncilConfig(result.config, "Q?", 1).hakemProfileId).toBeNull();
  });

  it("has no default referee: the field is required", () => {
    const raw = valid();
    delete raw.referee;
    expect(issuesOf(raw).join()).toContain("referee");
    expect(issuesOf({ ...valid(), referee: {} }).join()).toContain("referee.profileId");
  });

  it("has no default model: a profile without one is rejected", () => {
    const raw = valid();
    (raw.profiles as Array<Record<string, unknown>>)[0] = { id: "seat-1", kind: "http", provider: "openai" };
    expect(issuesOf(raw).join()).toContain("model");
    (raw.profiles as Array<Record<string, unknown>>)[0] = { id: "seat-1", kind: "http", provider: "openai", model: "  " };
    expect(issuesOf(raw).length).toBeGreaterThan(0);
  });

  it("rejects secret fields and key-shaped values with a clear message", () => {
    const withKey = valid();
    (withKey.profiles as Array<Record<string, unknown>>)[0]!.apiKey = "anything";
    expect(issuesOf(withKey)[0]).toContain("secret field");
    const nested = { ...valid(), ui: { token: "x" } };
    expect(issuesOf(nested)[0]).toContain("ui.token");
    const viaLabel = valid();
    (viaLabel.profiles as Array<Record<string, unknown>>)[1]!.label = "sk-ant-abcdefgh12345678";
    expect(issuesOf(viaLabel)[0]).toContain("looks like a secret");
    expect(findSecret({ list: ["ok", "Bearer abcdefghijkl"] })).toContain("config.list[1]");
    expect(findSecret({ fine: "text", n: 1, nothing: null })).toBeNull();
    expect(findSecret({ apiKeyEnv: "MY_ENV" })).toBeNull();
  });

  it("limits agents to 2–6 and rounds to 2–4", () => {
    expect(issuesOf({ ...valid(), defaults: { seats: ["seat-1"], rounds: 2, lang: "en" } }).length).toBeGreaterThan(0);
    expect(issuesOf({ ...valid(), defaults: { seats: Array(7).fill("seat-1"), rounds: 2, lang: "en" } }).length).toBeGreaterThan(0);
    for (const rounds of [1, 5, 2.5]) {
      expect(issuesOf({ ...valid(), defaults: { seats: ["seat-1", "seat-2"], rounds, lang: "en" } }).length).toBeGreaterThan(0);
    }
  });

  it("cross-checks ids: duplicates, unknown seats, unknown referee", () => {
    const duplicate = valid();
    (duplicate.profiles as unknown[]).push({ id: "seat-1", kind: "http", provider: "openai", model: "x" });
    expect(issuesOf(duplicate).join()).toContain("duplicate profile id: seat-1");
    expect(
      issuesOf({ ...valid(), defaults: { seats: ["seat-1", "ghost"], rounds: 2, lang: "en" } }).join(),
    ).toContain("unknown profile: ghost");
    expect(
      issuesOf({ ...valid(), referee: { profileId: "ghost", summarizeOverChars: 2400 } }).join(),
    ).toContain("referee uses unknown profile");
  });

  it("CLI profiles are v0.2; a non-https base URL and unknown fields are rejected", () => {
    const cli = valid();
    (cli.profiles as Array<Record<string, unknown>>)[0] = { id: "seat-1", kind: "cli", adapter: "claude", model: "x" };
    expect(issuesOf(cli).length).toBeGreaterThan(0);
    const http = valid();
    (http.profiles as Array<Record<string, unknown>>)[0]!.baseUrl = "http://insecure.example";
    expect(issuesOf(http).length).toBeGreaterThan(0);
    expect(issuesOf({ ...valid(), surprise: true }).length).toBeGreaterThan(0);
    expect(issuesOf({ ...valid(), version: 2 }).length).toBeGreaterThan(0);
    expect(issuesOf(null).length).toBeGreaterThan(0);
  });

  it("accepts the optional fields in range", () => {
    const raw = valid();
    (raw.profiles as Array<Record<string, unknown>>)[0] = {
      id: "seat-1",
      kind: "http",
      provider: "openrouter",
      model: "m",
      baseUrl: "https://gateway.example/v1",
      persona: "careful",
      color: "#aabbcc",
      glyph: "A",
      timeoutSec: 60,
    };
    expect(parseConfig({ ...raw, limits: { callTimeoutSec: 240, concurrency: { http: 4 } }, ui: { theme: "dark" } }).ok).toBe(true);
  });
});

function withProfile(extra: Record<string, unknown>): Record<string, unknown> {
  const raw = valid();
  (raw.profiles as Array<Record<string, unknown>>)[0] = { id: "seat-1", kind: "http", provider: "openai", model: "m", ...extra };
  return raw;
}

describe("model library fields (WP2)", () => {
  it("knows the ten providers", () => {
    expect([...PROVIDER_IDS]).toEqual([
      "openai", "anthropic", "openrouter", "gemini", "groq", "mistral", "deepseek", "xai", "ollama", "custom",
    ]);
  });

  it("accepts http://localhost:11434/v1 and rejects http://example.com", () => {
    for (const url of [
      "http://localhost:11434/v1",
      "http://127.0.0.1:1234/v1",
      "http://[::1]:8080/v1",
      "http://localhost",
      "https://gateway.example/v1",
    ]) {
      expect(parseConfig(withProfile({ provider: "custom", baseUrl: url })).ok, url).toBe(true);
    }
    for (const url of [
      "http://example.com",
      "http://example.com/v1",
      "http://localhost.evil.example/v1",
      "http://localhost@evil.example/v1",
      "ftp://localhost/v1",
      "https://user:pass@gateway.example/v1",
      "https://gateway.example/v1?key=abc",
      "https://gateway.example/v1#frag",
      " https://gateway.example/v1",
      "not a url",
    ]) {
      expect(parseConfig(withProfile({ provider: "custom", baseUrl: url })).ok, url).toBe(false);
    }
  });

  it("isAllowedBaseUrl / normalizeBaseUrl: trailing slashes go, limits hold", () => {
    expect(isAllowedBaseUrl("https://x.example/v1")).toBe(true);
    expect(isAllowedBaseUrl(`https://x.example/${"a".repeat(2100)}`)).toBe(false);
    expect(isAllowedBaseUrl("https://")).toBe(false);
    expect(normalizeBaseUrl("  https://x.example/v1//  ")).toBe("https://x.example/v1");
    expect(normalizeBaseUrl("http://example.com/v1")).toBeNull();
  });

  it("a custom endpoint needs a base URL; auth, keyRef and header names are checked", () => {
    expect(parseConfig(withProfile({ provider: "custom" })).ok).toBe(false);
    const ok = withProfile({
      provider: "custom",
      baseUrl: "http://localhost:1234/v1",
      auth: "x-api-key",
      keyRef: "custom:m-01abc",
      headerNames: ["X-Tenant", "x-team"],
    });
    expect(parseConfig(ok).ok).toBe(true);
    expect(parseConfig(withProfile({ auth: "basic" })).ok).toBe(false);
    for (const keyRef of ["Bad Ref", "open#h:x", "", "-lead"]) {
      expect(parseConfig(withProfile({ keyRef })).ok, keyRef).toBe(false);
    }
    for (const headerNames of [["Host"], ["content-length"], ["Cookie"], ["bad name"], ["a", "A"], Array.from({ length: 9 }, (_, i) => `x-h${i}`)]) {
      expect(parseConfig(withProfile({ headerNames })).ok, headerNames.join()).toBe(false);
    }
  });

  it("a config from before the library (no keyRef, auth or headers) is still valid", () => {
    expect(parseConfig(valid()).ok).toBe(true);
  });

  it("a header value in a config is rejected: names only", () => {
    expect(parseConfig(withProfile({ headers: { "x-tenant": "abc" } })).ok).toBe(false);
    expect(parseConfig(withProfile({ headerNames: ["x-tenant"], authorization: "Bearer abcdefgh12345678" })).ok).toBe(false);
  });
});

