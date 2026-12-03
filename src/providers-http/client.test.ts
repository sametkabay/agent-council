import { describe, expect, it } from "vitest";
import type { CouncilProfile, ProviderId } from "@/core/config";
import type { ModelRequest } from "@/core/types";
import { createFakeFetch, openAiReply } from "@/testing/fakeFetch";
import { createHttpModel, isRetryableStatus, parseRetryAfter, ProviderError } from "./client.ts";
import { effectiveAuth, keyRefOf, PROVIDER_LIST, PROVIDERS } from "./providers.ts";
import { buildWire } from "./wire.ts";

const KEY = "sk-test-SECRETKEY1234567890";

function profile(id: string, provider: ProviderId, model = "typed-by-user"): CouncilProfile {
  return { id, kind: "http", provider, model };
}

const answer: ModelRequest = { phase: "answer", round: 1, seat: 0, question: "Q?", prompt: "Question: Q?" };

function model(provider: ProviderId, fake: ReturnType<typeof createFakeFetch>, extra = {}) {
  return createHttpModel({
    profiles: [profile("seat-1", provider)],
    seats: ["seat-1"],
    getKey: () => KEY,
    fetch: fake.fetch,
    ...extra,
  });
}

describe("provider wire formats (fake fetch)", () => {
  it("OpenAI: chat completions with a bearer key, system + user", async () => {
    const fake = createFakeFetch(() => openAiReply("  hello  "));
    const reply = await model("openai", fake).complete(answer);
    expect(reply.text).toBe("hello");
    const call = fake.calls[0]!;
    expect(call.url).toBe("https://api.openai.com/v1/chat/completions");
    expect(call.method).toBe("POST");
    expect(call.headers.authorization).toBe(`Bearer ${KEY}`);
    const body = call.body as { model: string; messages: Array<{ role: string }> };
    expect(body.model).toBe("typed-by-user");
    expect(body.messages.map((message) => message.role)).toEqual(["system", "user"]);
  });

  it("OpenRouter: same shape, its own base URL", async () => {
    const fake = createFakeFetch(() => openAiReply("hi"));
    await model("openrouter", fake).complete(answer);
    expect(fake.calls[0]!.url).toBe("https://openrouter.ai/api/v1/chat/completions");
  });

  it("OpenAI content parts are joined", async () => {
    const fake = createFakeFetch(() => ({
      json: { choices: [{ message: { content: [{ type: "text", text: "a" }, "b", { x: 1 }] } }] },
    }));
    expect((await model("openai", fake).complete(answer)).text).toBe("ab");
  });

  it("Anthropic: /v1/messages, x-api-key, browser-access header, text blocks only", async () => {
    const fake = createFakeFetch(() => ({
      json: { content: [{ type: "thinking", text: "hidden" }, { type: "text", text: "visible" }] },
    }));
    const reply = await model("anthropic", fake).complete(answer);
    expect(reply.text).toBe("visible");
    const call = fake.calls[0]!;
    expect(call.url).toBe("https://api.anthropic.com/v1/messages");
    expect(call.headers["x-api-key"]).toBe(KEY);
    expect(call.headers["anthropic-version"]).toBe("2023-06-01");
    expect(call.headers["anthropic-dangerous-direct-browser-access"]).toBe("true");
    const body = call.body as { max_tokens: number; system: string; messages: unknown[] };
    expect(body.max_tokens).toBeGreaterThan(0);
    expect(body.system).toContain("council");
    expect(body.messages).toHaveLength(1);
  });

  it("Gemini: the key is a header, never part of the URL; thought parts are dropped", async () => {
    const fake = createFakeFetch(() => ({
      json: {
        candidates: [
          { content: { parts: [{ text: "thinking", thought: true }, { text: "answer" }] } },
        ],
      },
    }));
    const reply = await createHttpModel({
      profiles: [profile("seat-1", "gemini", "a model/with slash")],
      seats: ["seat-1"],
      getKey: () => KEY,
      fetch: fake.fetch,
    }).complete(answer);
    expect(reply.text).toBe("answer");
    const call = fake.calls[0]!;
    expect(call.url).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/a%20model%2Fwith%20slash:generateContent",
    );
    expect(call.url).not.toContain(KEY);
    expect(call.headers["x-goog-api-key"]).toBe(KEY);
  });

  it("a profile baseUrl replaces the default and a trailing slash is ignored", async () => {
    const fake = createFakeFetch(() => openAiReply("x"));
    await createHttpModel({
      profiles: [{ ...profile("seat-1", "openai"), baseUrl: "https://gateway.example/v1/" }],
      seats: ["seat-1"],
      getKey: () => KEY,
      fetch: fake.fetch,
    }).complete(answer);
    expect(fake.calls[0]!.url).toBe("https://gateway.example/v1/chat/completions");
  });

  it("empty or odd provider payloads give an empty text, not a crash", async () => {
    for (const provider of ["openai", "anthropic", "gemini"] as const) {
      const fake = createFakeFetch(() => ({ json: { nothing: true } }));
      expect((await model(provider, fake).complete(answer)).text).toBe("");
    }
    const fake = createFakeFetch(() => ({ json: null }));
    expect((await model("openai", fake).complete(answer)).text).toBe("");
  });
});

describe("providers list", () => {
  it("names ten providers and carries no model, default or suggestion", () => {
    expect(PROVIDER_LIST.map((item) => item.id)).toEqual([
      "openai", "anthropic", "openrouter", "gemini", "groq", "mistral", "deepseek", "xai", "ollama", "custom",
    ]);
    for (const info of Object.values(PROVIDERS)) {
      expect(Object.keys(info).sort()).toEqual([
        "auth", "baseUrl", "custom", "experimental", "family", "id", "listsModels", "monogram", "name",
      ]);
    }
  });

  it("maps each provider to a wire family and a preset", () => {
    const families = Object.fromEntries(PROVIDER_LIST.map((item) => [item.id, item.family]));
    expect(families).toEqual({
      openai: "openai",
      anthropic: "anthropic",
      gemini: "gemini",
      openrouter: "openai-compatible",
      groq: "openai-compatible",
      mistral: "openai-compatible",
      deepseek: "openai-compatible",
      xai: "openai-compatible",
      ollama: "openai-compatible",
      custom: "openai-compatible",
    });
    expect(PROVIDERS.ollama.baseUrl).toBe("http://localhost:11434/v1");
    expect(PROVIDERS.ollama.auth).toBe("none");
    expect(PROVIDERS.custom.baseUrl).toBe("");
    expect(PROVIDER_LIST.filter((item) => item.experimental).map((item) => item.id)).toEqual([
      "groq", "mistral", "deepseek", "xai",
    ]);
    expect(PROVIDERS.anthropic.listsModels).toBe(false);
    expect(PROVIDER_LIST.every((item) => item.custom === (item.id === "custom"))).toBe(true);
    expect(PROVIDER_LIST.filter((item) => item.id !== "custom").every((item) => item.monogram.length === 2)).toBe(true);
  });

  it("effectiveAuth prefers the profile's own choice; keyRefOf falls back to the provider id", () => {
    expect(effectiveAuth("custom", undefined)).toBe("bearer");
    expect(effectiveAuth("custom", "none")).toBe("none");
    expect(effectiveAuth("ollama", undefined)).toBe("none");
    expect(keyRefOf({ provider: "groq" })).toBe("groq");
    expect(keyRefOf({ provider: "custom", keyRef: "custom:m-1" })).toBe("custom:m-1");
  });
});

describe("OpenAI-compatible family (WP2)", () => {
  const custom = (extra: Partial<CouncilProfile>): CouncilProfile => ({
    id: "seat-1", kind: "http", provider: "custom", model: "llama3", baseUrl: "http://localhost:1234/v1/", ...extra,
  });
  const run = async (profiles: CouncilProfile[], extra = {}) => {
    const fake = createFakeFetch(() => openAiReply("ok"));
    const client = createHttpModel({ profiles, seats: [profiles[0]!.id], getKey: () => KEY, fetch: fake.fetch, ...extra });
    await client.complete(answer);
    return fake.calls[0]!;
  };

  it("posts to {base}/chat/completions with a bearer key by default", async () => {
    const call = await run([custom({})]);
    expect(call.url).toBe("http://localhost:1234/v1/chat/completions");
    expect(call.headers.authorization).toBe(`Bearer ${KEY}`);
    expect((call.body as { model: string }).model).toBe("llama3");
  });

  it("x-api-key auth sends that header and no Authorization", async () => {
    const call = await run([custom({ auth: "x-api-key" })]);
    expect(call.headers["x-api-key"]).toBe(KEY);
    expect(call.headers.authorization).toBeUndefined();
  });

  it("auth none sends no key at all and needs none", async () => {
    const fake = createFakeFetch(() => openAiReply("ok"));
    const client = createHttpModel({
      profiles: [custom({ auth: "none" })], seats: ["seat-1"], getKey: () => null, fetch: fake.fetch,
    });
    await client.complete(answer);
    const call = fake.calls[0]!;
    expect(call.headers.authorization).toBeUndefined();
    expect(call.headers["x-api-key"]).toBeUndefined();
    expect(JSON.stringify(call.headers)).not.toContain("Bearer");
  });

  it("each preset family member uses its own base URL; Ollama needs no key", async () => {
    const urls: Record<string, string> = {
      groq: "https://api.groq.com/openai/v1/chat/completions",
      mistral: "https://api.mistral.ai/v1/chat/completions",
      deepseek: "https://api.deepseek.com/v1/chat/completions",
      xai: "https://api.x.ai/v1/chat/completions",
    };
    for (const [provider, url] of Object.entries(urls)) {
      const call = await run([{ id: "seat-1", kind: "http", provider: provider as ProviderId, model: "m" }]);
      expect(call.url).toBe(url);
      expect(call.headers.authorization).toBe(`Bearer ${KEY}`);
    }
    const fake = createFakeFetch(() => openAiReply("ok"));
    await createHttpModel({
      profiles: [profile("seat-1", "ollama")], seats: ["seat-1"], getKey: () => null, fetch: fake.fetch,
    }).complete(answer);
    expect(fake.calls[0]!.url).toBe("http://localhost:11434/v1/chat/completions");
    expect(fake.calls[0]!.headers.authorization).toBeUndefined();
  });

  it("looks the key up by keyRef: a custom slot, else the provider id", async () => {
    const asked: string[] = [];
    const getKey = (ref: string) => (asked.push(ref), KEY);
    await run([custom({ keyRef: "custom:m-7" })], { getKey });
    await run([profile("seat-1", "openai")], { getKey });
    expect(asked).toEqual(["custom:m-7", "openai"]);
  });

  it("extra header values come from getHeaders, never override a built-in header, and are scrubbed from errors", async () => {
    const tenant = "tenant-value-123456";
    const fake = createFakeFetch(() => ({ status: 500, text: `upstream said ${tenant}` }));
    const client = createHttpModel({
      profiles: [custom({ headerNames: ["X-Tenant", "Authorization"] })],
      seats: ["seat-1"],
      getKey: () => KEY,
      getHeaders: (_ref, names) => Object.fromEntries(names.map((name) => [name, name === "X-Tenant" ? tenant : "evil"])),
      fetch: fake.fetch,
    });
    const error = (await client.complete(answer).catch((e: unknown) => e)) as Error;
    const call = fake.calls[0]!;
    expect(call.headers["x-tenant"]).toBe(tenant);
    expect(call.headers.authorization).toBe(`Bearer ${KEY}`);
    expect(error.message).not.toContain(tenant);
  });

  it("a missing header value fails before any request; so does a custom profile with no base URL", async () => {
    const fake = createFakeFetch(() => openAiReply("x"));
    const noValue = createHttpModel({
      profiles: [custom({ headerNames: ["x-tenant"] })], seats: ["seat-1"], getKey: () => KEY, fetch: fake.fetch,
    });
    await expect(noValue.complete(answer)).rejects.toThrow("No value for the x-tenant header");
    const noBase = createHttpModel({
      profiles: [{ id: "seat-1", kind: "http", provider: "custom", model: "m" }],
      seats: ["seat-1"], getKey: () => KEY, fetch: fake.fetch,
    });
    await expect(noBase.complete(answer)).rejects.toThrow("needs a base URL");
    expect(fake.calls).toHaveLength(0);
  });

  it("a missing key names the slot, not the key", async () => {
    const client = createHttpModel({
      profiles: [custom({ keyRef: "custom:m-7" })], seats: ["seat-1"], getKey: () => null,
      fetch: createFakeFetch(() => openAiReply("x")).fetch,
    });
    await expect(client.complete(answer)).rejects.toThrow("No API key for custom:m-7");
  });

  it("buildWire: extras win nothing over built-ins; token caps use the right field name", () => {
    const base = { provider: "custom" as const, model: "m", apiKey: KEY, baseUrl: "http://localhost:1/v1", system: "s", user: "u" };
    const wire = buildWire({ ...base, headers: { "CONTENT-TYPE": "text/plain", "x-extra": "1" }, maxTokens: 1 });
    expect(wire.headers["Content-Type"]).toBe("application/json");
    expect(wire.headers["CONTENT-TYPE"]).toBeUndefined();
    expect(wire.headers["x-extra"]).toBe("1");
    expect((wire.body as { max_tokens: number }).max_tokens).toBe(1);
    const openai = buildWire({ ...base, provider: "openai", baseUrl: undefined, maxTokens: 1 });
    expect((openai.body as Record<string, unknown>).max_completion_tokens).toBe(1);
    expect((openai.body as Record<string, unknown>).max_tokens).toBeUndefined();
    const anthropic = buildWire({ ...base, provider: "anthropic", baseUrl: undefined, maxTokens: 1 });
    expect((anthropic.body as { max_tokens: number }).max_tokens).toBe(1);
    const gemini = buildWire({ ...base, provider: "gemini", baseUrl: undefined, maxTokens: 1 });
    expect((gemini.body as { generationConfig: unknown }).generationConfig).toEqual({ maxOutputTokens: 1 });
    expect(() => buildWire({ ...base, baseUrl: undefined })).toThrow("needs a base URL");
  });
});

describe("seat to profile mapping", () => {
  it("routes each seat and the referee to its own provider", async () => {
    const fake = createFakeFetch((call) =>
      call.url.includes("anthropic") ? { json: { content: [{ type: "text", text: "a" }] } } : openAiReply("o"),
    );
    const client = createHttpModel({
      profiles: [profile("seat-1", "openai"), profile("seat-2", "anthropic"), profile("referee", "openrouter")],
      seats: ["seat-1", "seat-2"],
      getKey: (provider) => `key-for-${provider}`,
      fetch: fake.fetch,
    });
    await client.complete({ ...answer, seat: 0 });
    await client.complete({ ...answer, seat: 1 });
    await client.complete({
      phase: "referee",
      round: 2,
      seat: "hakem",
      question: "Q?",
      prompt: "shorten",
      hakemProfileId: "referee",
    });
    expect(fake.calls.map((call) => new URL(call.url).host)).toEqual([
      "api.openai.com",
      "api.anthropic.com",
      "openrouter.ai",
    ]);
    expect(fake.calls[2]!.headers.authorization).toBe("Bearer key-for-openrouter");
  });

  it("fails clearly when no profile or no key exists", async () => {
    const fake = createFakeFetch(() => openAiReply("x"));
    const client = createHttpModel({
      profiles: [profile("seat-1", "openai")],
      seats: ["seat-1"],
      getKey: () => null,
      fetch: fake.fetch,
    });
    await expect(client.complete(answer)).rejects.toThrow("No API key for openai");
    await expect(client.complete({ ...answer, seat: 3 })).rejects.toThrow("No model profile");
    await expect(
      client.complete({ ...answer, phase: "referee", seat: "hakem" }),
    ).rejects.toThrow("No model profile");
    expect(fake.calls).toHaveLength(0);
  });
});

describe("errors never carry the key", () => {
  it("a 401 says the key was rejected and leaves the body out", async () => {
    const fake = createFakeFetch(() => ({
      status: 401,
      text: `Incorrect API key provided: ${KEY}`,
    }));
    const error = await model("openai", fake).complete(answer).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ProviderError);
    expect((error as ProviderError).status).toBe(401);
    expect((error as Error).message).not.toContain(KEY);
    expect((error as Error).message).toContain("rejected the API key");
  });

  it("a 500 body is trimmed and redacted, whatever shape the key has", async () => {
    const odd = "plain-key-without-prefix-9876543210";
    const fake = createFakeFetch(() => ({ status: 500, text: `boom ${odd} and ${KEY}\n  more` }));
    const client = createHttpModel({
      profiles: [profile("seat-1", "openai")],
      seats: ["seat-1"],
      getKey: () => odd,
      fetch: fake.fetch,
    });
    const error = (await client.complete(answer).catch((e: unknown) => e)) as Error;
    expect(error.message).toMatch(/^HTTP 500: boom /);
    expect(error.message).not.toContain(odd);
    expect(error.message).not.toContain(KEY);
  });

  it("a network failure is reported as network or CORS, with the key scrubbed", async () => {
    const fake = createFakeFetch(() => ({ reject: new TypeError(`Failed to fetch ${KEY}`) }));
    const error = (await model("openai", fake).complete(answer).catch((e: unknown) => e)) as Error;
    expect(error.message).toBe("Network or CORS error");
    const other = createFakeFetch(() => ({ reject: new Error(`socket closed for ${KEY}`) }));
    const second = (await model("openai", other).complete(answer).catch((e: unknown) => e)) as Error;
    expect(second.message).not.toContain(KEY);
    const odd = createFakeFetch(() => ({ reject: "text failure" as unknown as Error }));
    const third = (await model("openai", odd).complete(answer).catch((e: unknown) => e)) as Error;
    expect(third.message).toBe("text failure");
  });

  it("a timeout aborts the call and says so", async () => {
    const fake = createFakeFetch(
      (call) =>
        new Promise((_resolve, reject) => {
          call.signal?.addEventListener("abort", () => reject(call.signal?.reason));
        }),
    );
    const error = (await model("openai", fake, { timeoutMs: 20 }).complete(answer).catch((e: unknown) => e)) as Error;
    expect(error.message).toBe("Timed out after 0s");
  });

  it("a profile timeout wins over the default", async () => {
    const fake = createFakeFetch(() => openAiReply("x"));
    const client = createHttpModel({
      profiles: [{ ...profile("seat-1", "openai"), timeoutSec: 30 }],
      seats: ["seat-1"],
      getKey: () => KEY,
      fetch: fake.fetch,
    });
    await client.complete(answer);
    expect(fake.calls[0]!.signal).toBeInstanceOf(AbortSignal);
  });
});

describe("concurrency limit", () => {
  it("never has more calls in flight than the limit, and finishes them all", async () => {
    let active = 0;
    let peak = 0;
    const fake = createFakeFetch(async () => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active -= 1;
      return openAiReply("ok");
    });
    const client = model("openai", fake, { concurrency: 2 });
    const replies = await Promise.all(Array.from({ length: 7 }, () => client.complete(answer)));
    expect(replies).toHaveLength(7);
    expect(peak).toBe(2);
  });

  it("a failed call frees its slot", async () => {
    let n = 0;
    const fake = createFakeFetch(() => (n++ === 0 ? { status: 500, text: "no" } : openAiReply("ok")));
    const client = model("openai", fake, { concurrency: 1 });
    const results = await Promise.allSettled([client.complete(answer), client.complete(answer)]);
    expect(results.map((result) => result.status)).toEqual(["rejected", "fulfilled"]);
  });
});

describe("retry classification", () => {
  it("retries network, timeout, 408/425/429 and 5xx; never 400/401/403/404", () => {
    for (const status of [null, 408, 425, 429, 500, 502, 503, 529]) expect(isRetryableStatus(status), String(status)).toBe(true);
    for (const status of [400, 401, 403, 404, 422]) expect(isRetryableStatus(status), String(status)).toBe(false);
  });

  it("marks errors by cause", async () => {
    const e401 = (await model("openai", createFakeFetch(() => ({ status: 401, text: "no" }))).complete(answer).catch((e: unknown) => e)) as ProviderError;
    expect(e401.retryable).toBe(false);
    const e503 = (await model("openai", createFakeFetch(() => ({ status: 503, text: "busy" }))).complete(answer).catch((e: unknown) => e)) as ProviderError;
    expect(e503.retryable).toBe(true);
    const net = (await model("openai", createFakeFetch(() => ({ reject: new TypeError("x") }))).complete(answer).catch((e: unknown) => e)) as ProviderError;
    expect(net.retryable).toBe(true);
    const noKey = createHttpModel({ profiles: [profile("seat-1", "openai")], seats: ["seat-1"], getKey: () => null, fetch: createFakeFetch(() => ({ status: 200, text: "" })).fetch });
    expect(((await noKey.complete(answer).catch((e: unknown) => e)) as ProviderError).retryable).toBe(false);
  });

  it("reads Retry-After as seconds or an HTTP date", async () => {
    expect(parseRetryAfter("7")).toBe(7000);
    expect(parseRetryAfter(null)).toBeNull();
    expect(parseRetryAfter("soon")).toBeNull();
    expect(parseRetryAfter("Wed, 21 Oct 2015 07:28:10 GMT", Date.parse("Wed, 21 Oct 2015 07:28:00 GMT"))).toBe(10_000);
    const fake = createFakeFetch(() => ({ status: 429, text: "slow down", headers: { "retry-after": "3" } }));
    const error = (await model("openai", fake).complete(answer).catch((e: unknown) => e)) as ProviderError;
    expect(error.retryAfterMs).toBe(3000);
    expect(error.retryable).toBe(true);
  });
});
