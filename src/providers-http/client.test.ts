import { describe, expect, it } from "vitest";
import type { CouncilProfile, ProviderId } from "@/core/config";
import type { ModelRequest } from "@/core/types";
import { createFakeFetch, openAiReply } from "@/testing/fakeFetch";
import { createHttpModel, ProviderError } from "./client.ts";
import { PROVIDER_LIST, PROVIDERS } from "./providers.ts";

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
  it("names four providers and carries no model, default or suggestion", () => {
    expect(PROVIDER_LIST.map((item) => item.id)).toEqual(["openai", "anthropic", "openrouter", "gemini"]);
    for (const info of Object.values(PROVIDERS)) {
      expect(Object.keys(info).sort()).toEqual(["baseUrl", "id", "name"]);
    }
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
