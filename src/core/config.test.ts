import { describe, expect, it } from "vitest";
import { findSecret, parseConfig, toCouncilConfig, type CouncilProfileConfig } from "./config.ts";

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
