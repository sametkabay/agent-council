import { describe, expect, it } from "vitest";
import { createFakeFetch, type FakeCall, type FakeReply } from "@/testing/fakeFetch";
import {
  CONNECTION_TIMEOUT_MS,
  codeForStatus,
  fetchModels,
  testConnection,
  type ConnectionTarget,
} from "./connection.ts";

const KEY = "sk-test-0000-abcdefgh";
const openai: ConnectionTarget = { provider: "openai", apiKey: KEY };
const local: ConnectionTarget = { provider: "custom", baseUrl: "http://localhost:1234/v1", auth: "none", apiKey: null };

const LIST = { json: { data: [{ id: "gpt-b" }, { id: "gpt-a" }, { id: "" }, {}] } };
const CHAT = { json: { choices: [{ message: { content: "p" } }] } };

function fake(handler: (call: FakeCall) => FakeReply | Promise<FakeReply>) {
  return createFakeFetch(handler);
}

describe("codeForStatus", () => {
  it("maps HTTP statuses to codes", () => {
    expect([401, 403, 404, 429, 500, 503, 400, 422].map(codeForStatus)).toEqual([
      "auth", "auth", "not_found", "rate_limit", "server", "server", "bad_request", "bad_request",
    ]);
  });
});

describe("fetchModels", () => {
  it("parses an OpenAI-style list: ids only, sorted, GET with a bearer header, key never in the URL", async () => {
    const f = fake(() => LIST);
    const result = await fetchModels(openai, { fetch: f.fetch });
    expect(result).toEqual({ ok: true, models: ["gpt-a", "gpt-b"], listed: true });
    const call = f.calls[0]!;
    expect(call.method).toBe("GET");
    expect(call.url).toBe("https://api.openai.com/v1/models");
    expect(call.headers.authorization).toBe(`Bearer ${KEY}`);
    expect(call.url).not.toContain(KEY);
  });

  it("uses the auth style of a compatible endpoint, and extra headers that never override it", async () => {
    const f = fake(() => LIST);
    await fetchModels(
      { provider: "custom", baseUrl: "https://gw.example/v1/", auth: "x-api-key", apiKey: KEY, headers: { "X-Tenant": "t-1", "X-API-KEY": "evil" } },
      { fetch: f.fetch },
    );
    const call = f.calls[0]!;
    expect(call.url).toBe("https://gw.example/v1/models");
    expect(call.headers["x-api-key"]).toBe(KEY);
    expect(call.headers.authorization).toBeUndefined();
    expect(call.headers["x-tenant"]).toBe("t-1");
  });

  it("Gemini: key in x-goog-api-key, models/ prefix stripped, only generateContent models", async () => {
    const f = fake(() => ({
      json: {
        models: [
          { name: "models/gemini-b", supportedGenerationMethods: ["generateContent"] },
          { name: "models/embed-1", supportedGenerationMethods: ["embedContent"] },
          { name: "models/gemini-a" },
          {},
        ],
      },
    }));
    const result = await fetchModels({ provider: "gemini", apiKey: KEY }, { fetch: f.fetch });
    expect(result).toEqual({ ok: true, models: ["gemini-a", "gemini-b"], listed: true });
    expect(f.calls[0]!.headers["x-goog-api-key"]).toBe(KEY);
    expect(f.calls[0]!.url).toBe("https://generativelanguage.googleapis.com/v1beta/models");
    expect(f.calls[0]!.url).not.toContain(KEY);
  });

  it("Anthropic has no list: not an error, and no request", async () => {
    const f = fake(() => LIST);
    expect(await fetchModels({ provider: "anthropic", apiKey: KEY }, { fetch: f.fetch })).toEqual({
      ok: true, models: [], listed: false,
    });
    expect(f.calls).toHaveLength(0);
  });

  it("needs a key unless auth is none, and a base URL for a custom endpoint", async () => {
    const f = fake(() => LIST);
    expect(await fetchModels({ provider: "openai", apiKey: null }, { fetch: f.fetch })).toEqual({ ok: false, code: "no_key" });
    expect(await fetchModels({ provider: "custom", apiKey: KEY }, { fetch: f.fetch })).toEqual({ ok: false, code: "no_base_url" });
    expect((await fetchModels(local, { fetch: f.fetch })).ok).toBe(true);
    expect(f.calls[0]!.headers.authorization).toBeUndefined();
  });

  it("maps 401, 404, 429, 500 and an odd body to codes, and never returns the body", async () => {
    const outcomes: Array<[FakeReply, string, number | undefined]> = [
      [{ status: 401, text: `bad key ${KEY}` }, "auth", 401],
      [{ status: 404, text: "nope" }, "not_found", 404],
      [{ status: 429, text: "slow" }, "rate_limit", 429],
      [{ status: 502, text: "down" }, "server", 502],
      [{ json: { not: "a list" } }, "bad_response", undefined],
      [{ text: "<html>not json</html>" }, "bad_response", undefined],
    ];
    for (const [reply, code, status] of outcomes) {
      const result = await fetchModels(openai, { fetch: fake(() => reply).fetch });
      expect(result).toEqual(status === undefined ? { ok: false, code } : { ok: false, code, status });
      expect(JSON.stringify(result)).not.toContain(KEY);
    }
  });

  it("network errors: CORS-style for a remote host, a local-server hint for localhost", async () => {
    const boom = fake(() => ({ reject: new TypeError(`Failed to fetch ${KEY}`) }));
    expect(await fetchModels(openai, { fetch: boom.fetch })).toEqual({ ok: false, code: "network" });
    expect(await fetchModels(local, { fetch: boom.fetch })).toEqual({ ok: false, code: "local_unreachable" });
    const v6 = { provider: "custom" as const, baseUrl: "http://[::1]:8080/v1", auth: "none" as const, apiKey: null };
    expect(await fetchModels(v6, { fetch: boom.fetch })).toEqual({ ok: false, code: "local_unreachable" });
  });

  it("times out, and a caller's cancel is its own code", async () => {
    const hang = fake((call) => new Promise((_resolve, reject) => {
      call.signal?.addEventListener("abort", () => reject(call.signal?.reason));
    }));
    expect(await fetchModels(openai, { fetch: hang.fetch, timeoutMs: 15 })).toEqual({ ok: false, code: "timeout" });
    const controller = new AbortController();
    const pending = fetchModels(openai, { fetch: hang.fetch, signal: controller.signal });
    controller.abort();
    expect(await pending).toEqual({ ok: false, code: "aborted" });
  });

  it("the default limit is 20 seconds", () => {
    expect(CONNECTION_TIMEOUT_MS).toBe(20_000);
  });
});

describe("testConnection", () => {
  const ticks = (...values: number[]) => {
    let i = 0;
    return () => values[Math.min(i++, values.length - 1)]!;
  };

  it("lists first; the model must be in the list; the time is measured; no chat call is made", async () => {
    const f = fake(() => LIST);
    const result = await testConnection(openai, "gpt-a", { fetch: f.fetch, now: ticks(100, 512) });
    expect(result).toEqual({ ok: true, ms: 412, via: "list" });
    expect(f.calls.map((call) => call.method)).toEqual(["GET"]);
  });

  it("a model that is not in the list is not_found", async () => {
    const result = await testConnection(openai, "gpt-zzz", { fetch: fake(() => LIST).fetch });
    expect(result).toMatchObject({ ok: false, code: "not_found" });
  });

  it("no list (Anthropic): one chat call capped at one token, with the right headers", async () => {
    const f = fake(() => ({ json: { content: [{ type: "text", text: "p" }] } }));
    const result = await testConnection({ provider: "anthropic", apiKey: KEY }, "claude-x", { fetch: f.fetch });
    expect(result).toMatchObject({ ok: true, via: "chat" });
    expect(f.calls).toHaveLength(1);
    const call = f.calls[0]!;
    expect(call.url).toBe("https://api.anthropic.com/v1/messages");
    expect(call.headers["x-api-key"]).toBe(KEY);
    expect((call.body as { max_tokens: number }).max_tokens).toBe(1);
  });

  it("an endpoint with no /models (404, 405, 501, junk) falls back to the one-token chat call", async () => {
    for (const listReply of [{ status: 404, text: "" }, { status: 405, text: "" }, { status: 501, text: "" }, { json: { x: 1 } }] as FakeReply[]) {
      const f = fake((call) => (call.method === "GET" ? listReply : CHAT));
      const result = await testConnection(local, "llama3", { fetch: f.fetch });
      expect(result).toMatchObject({ ok: true, via: "chat" });
      expect(f.calls.map((call) => call.method)).toEqual(["GET", "POST"]);
      expect(f.calls[1]!.url).toBe("http://localhost:1234/v1/chat/completions");
      expect((f.calls[1]!.body as { max_tokens: number }).max_tokens).toBe(1);
    }
  });

  it("an empty list also falls back to the chat call", async () => {
    const f = fake((call) => (call.method === "GET" ? { json: { data: [] } } : CHAT));
    expect(await testConnection(openai, "m", { fetch: f.fetch })).toMatchObject({ ok: true, via: "chat" });
  });

  it("auth and rate-limit errors on the list are final: no chat call follows", async () => {
    for (const [status, code] of [[401, "auth"], [403, "auth"], [429, "rate_limit"], [500, "server"]] as const) {
      const f = fake(() => ({ status, text: `echo ${KEY}` }));
      const result = await testConnection(openai, "m", { fetch: f.fetch });
      expect(result).toMatchObject({ ok: false, code, status });
      expect(f.calls).toHaveLength(1);
      expect(JSON.stringify(result)).not.toContain(KEY);
    }
  });

  it("a failing chat call reports its own code: 401, 404, 429, 400, network, timeout", async () => {
    const anthropic: ConnectionTarget = { provider: "anthropic", apiKey: KEY };
    for (const [status, code] of [[401, "auth"], [404, "not_found"], [429, "rate_limit"], [400, "bad_request"]] as const) {
      const result = await testConnection(anthropic, "m", { fetch: fake(() => ({ status, text: "x" })).fetch });
      expect(result).toMatchObject({ ok: false, code, status });
    }
    const net = fake(() => ({ reject: new TypeError("Failed to fetch") }));
    expect(await testConnection(anthropic, "m", { fetch: net.fetch })).toMatchObject({ ok: false, code: "network" });
    const hang = fake((call) => new Promise((_r, reject) => {
      call.signal?.addEventListener("abort", () => reject(call.signal?.reason));
    }));
    expect(await testConnection(anthropic, "m", { fetch: hang.fetch, timeoutMs: 15 })).toMatchObject({ ok: false, code: "timeout" });
  });

  it("the list and the chat call share one deadline", async () => {
    const f = fake(async (call) => {
      if (call.method === "GET") {
        await new Promise((resolve) => setTimeout(resolve, 150));
        return { status: 404, text: "" };
      }
      return new Promise((_resolve, reject) => {
        call.signal?.addEventListener("abort", () => reject(call.signal?.reason));
      });
    });
    const started = performance.now();
    const result = await testConnection(local, "m", { fetch: f.fetch, timeoutMs: 250 });
    expect(result).toMatchObject({ ok: false, code: "timeout" });
    // Two separate 250 ms limits would have taken 400 ms.
    expect(performance.now() - started).toBeLessThan(350);
  });

  it("checks key and base URL before any request", async () => {
    const f = fake(() => LIST);
    expect(await testConnection({ provider: "openai", apiKey: "" }, "m", { fetch: f.fetch })).toMatchObject({ ok: false, code: "no_key" });
    expect(await testConnection({ provider: "custom", apiKey: KEY }, "m", { fetch: f.fetch })).toMatchObject({ ok: false, code: "no_base_url" });
    expect(f.calls).toHaveLength(0);
  });
});
