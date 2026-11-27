import { describe, expect, it } from "vitest";
import type { CouncilProfile, ProviderId } from "@/core/config";
import type { ModelDelta, ModelRequest } from "@/core/types";
import { createFakeFetch, openAiEvent, type FakeReply } from "@/testing/fakeFetch";
import { createHttpModel, ProviderError } from "./client.ts";
import { readStreamEvent } from "./wire.ts";

const KEY = "sk-test-SECRETKEY1234567890";
const answer: ModelRequest = { phase: "answer", round: 1, seat: 0, question: "Q?", prompt: "Question: Q?" };

function profile(provider: ProviderId): CouncilProfile {
  return { id: "seat-1", kind: "http", provider, model: "m" };
}

function model(provider: ProviderId, fake: ReturnType<typeof createFakeFetch>, extra = {}) {
  return createHttpModel({ profiles: [profile(provider)], seats: ["seat-1"], getKey: () => KEY, fetch: fake.fetch, ...extra });
}

function collector() {
  const deltas: ModelDelta[] = [];
  return {
    deltas,
    onDelta: (delta: ModelDelta) => deltas.push(delta),
    text: () => deltas.map((delta) => delta.text ?? "").join(""),
    reasoning: () => deltas.map((delta) => delta.reasoning ?? "").join(""),
  };
}

const DONE = "data: [DONE]\n\n";

describe("OpenAI-compatible streaming", () => {
  it("asks for a stream only when someone listens, and joins the pieces in order", async () => {
    const fake = createFakeFetch(() => ({
      sse: [openAiEvent({ role: "assistant" }), openAiEvent({ content: "Hel" }), openAiEvent({ content: "lo " }), openAiEvent({ content: "world" }, "stop"), DONE],
    }));
    const seen = collector();
    const reply = await model("openai", fake).complete(answer, { onDelta: seen.onDelta });
    expect(reply.text).toBe("Hello world");
    expect(reply.reasoning).toBeUndefined();
    expect((fake.calls[0]!.body as { stream?: boolean }).stream).toBe(true);
    // The last word of a piece waits for what follows it (it could be the start of a key).
    expect(seen.deltas).toEqual([{ text: "Hello " }, { text: "world" }]);

    const plain = createFakeFetch(() => ({ json: { choices: [{ message: { content: "x" } }] } }));
    await model("openai", plain).complete(answer);
    expect((plain.calls[0]!.body as { stream?: boolean }).stream).toBeUndefined();
  });

  it("keeps reasoning apart from the answer (reasoning_content and reasoning)", async () => {
    const fake = createFakeFetch(() => ({
      sse: [
        openAiEvent({ reasoning_content: "Let me " }),
        openAiEvent({ reasoning_content: "think." }),
        openAiEvent({ reasoning: " More." }),
        openAiEvent({ content: "Answer", reasoning_content: null }),
        openAiEvent({}, "stop"),
        DONE,
      ],
    }));
    const seen = collector();
    const ok = await model("openrouter", fake).complete(answer, { onDelta: seen.onDelta });
    expect(ok.text).toBe("Answer");
    expect(ok.reasoning).toBe("Let me think. More.");
    expect(seen.reasoning()).toBe("Let me think. More.");
    expect(seen.text()).toBe("Answer");
  });

  it("reassembles events cut between chunks, and a bare finish_reason without [DONE]", async () => {
    const whole = openAiEvent({ content: "split here" }) + openAiEvent({}, "stop");
    const cuts = [7, 31, 32, 60];
    const chunks: string[] = [];
    let from = 0;
    for (const cut of cuts) {
      chunks.push(whole.slice(from, cut));
      from = cut;
    }
    chunks.push(whole.slice(from));
    const fake = createFakeFetch(() => ({ sse: chunks }));
    const reply = await model("openai", fake).complete(answer, { onDelta: () => undefined });
    expect(reply.text).toBe("split here");
  });

  it("ignores usage-only and malformed events", async () => {
    const fake = createFakeFetch(() => ({
      sse: [": ping\n\n", "data: not json\n\n", 'data: {"choices":[],"usage":{"total_tokens":3}}\n\n', openAiEvent({ content: [{ text: "a" }, "b"] }), openAiEvent({}, "stop"), DONE],
    }));
    expect((await model("openai", fake).complete(answer, { onDelta: () => undefined })).text).toBe("ab");
  });

  it("falls back to one piece when the server ignores stream and replies with JSON", async () => {
    const fake = createFakeFetch(() => ({
      json: { choices: [{ message: { content: "whole", reasoning_content: "thought" } }] },
    }));
    const seen = collector();
    const reply = await model("openai", fake).complete(answer, { onDelta: seen.onDelta });
    expect(reply.text).toBe("whole");
    expect(reply.reasoning).toBe("thought");
    expect(seen.deltas).toEqual([]);
    expect(fake.calls).toHaveLength(1);
  });

  it("falls back to one piece when the content type is not an event stream", async () => {
    const fake = createFakeFetch(() => ({ sse: [JSON.stringify({ choices: [{ message: { content: "plain" } }] })], contentType: "application/json" }));
    expect((await model("openai", fake).complete(answer, { onDelta: () => undefined })).text).toBe("plain");
  });

  it("asks again without stream when the server refuses it", async () => {
    let n = 0;
    const fake = createFakeFetch((): FakeReply => {
      n += 1;
      return n === 1 ? { status: 400, text: '{"error":"unknown parameter: stream"}' } : { json: { choices: [{ message: { content: "ok" } }] } };
    });
    const reply = await model("openai", fake).complete(answer, { onDelta: () => undefined });
    expect(reply.text).toBe("ok");
    expect(fake.calls.map((call) => (call.body as { stream?: boolean }).stream)).toEqual([true, undefined]);
  });

  it("does not retry an auth failure, and never repeats the body", async () => {
    const fake = createFakeFetch(() => ({ status: 401, text: `bad key ${KEY}` }));
    const error = await model("openai", fake)
      .complete(answer, { onDelta: () => undefined })
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ProviderError);
    expect((error as ProviderError).status).toBe(401);
    expect((error as ProviderError).message).not.toContain(KEY);
    expect(fake.calls).toHaveLength(1);
  });

  it("a stream that is cut before it finished is an error, and what was shown stays scrubbed", async () => {
    const fake = createFakeFetch(() => ({ sse: [openAiEvent({ content: "half an ans" })], then: "end" }));
    const seen = collector();
    const error = await model("openai", fake)
      .complete(answer, { onDelta: seen.onDelta })
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ProviderError);
    expect((error as ProviderError).message).toMatch(/before the reply was complete/);
    expect(seen.text()).toBe("half an ans");
  });

  it("a broken connection mid-stream is a network error", async () => {
    const fake = createFakeFetch(() => ({ sse: [openAiEvent({ content: "x" })], then: "error" }));
    await expect(model("openai", fake).complete(answer, { onDelta: () => undefined })).rejects.toThrow(/Network or CORS error/);
  });

  it("an error event inside the stream fails the call without the provider's text", async () => {
    const fake = createFakeFetch(() => ({ sse: [openAiEvent({ content: "x" }), `data: ${JSON.stringify({ error: { code: "overloaded", message: `key ${KEY}` } })}\n\n`] }));
    const error = await model("openai", fake)
      .complete(answer, { onDelta: () => undefined })
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ProviderError);
    expect((error as ProviderError).message).toContain("overloaded");
    expect((error as ProviderError).message).not.toContain(KEY);
  });

  it("an abort closes the stream and says so", async () => {
    const fake = createFakeFetch(() => ({ sse: [openAiEvent({ content: "x " })], then: "hang" }));
    const controller = new AbortController();
    const seen = collector();
    const pending = model("openai", fake).complete(answer, {
      onDelta: (delta) => {
        seen.onDelta(delta);
        controller.abort();
      },
      signal: controller.signal,
    });
    await expect(pending).rejects.toThrow("Cancelled");
    expect(seen.text()).toBe("x ");
  });

  it("an abort before the answer starts is also a cancel", async () => {
    const fake = createFakeFetch(() => ({ sse: [], then: "hang" }));
    const controller = new AbortController();
    const pending = model("openai", fake).complete(answer, { onDelta: () => undefined, signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toThrow("Cancelled");
  });

  it("the timeout covers a stream that never ends", async () => {
    const fake = createFakeFetch(() => ({ sse: [openAiEvent({ content: "x" })], then: "hang" }));
    await expect(model("openai", fake, { timeoutMs: 30 }).complete(answer, { onDelta: () => undefined })).rejects.toThrow(/Timed out/);
  });
});

describe("redaction of streamed pieces", () => {
  it("never shows a key that a chunk boundary cut in two", async () => {
    const chunks = ["The key is sk-test-SECRE", "TKEY1234567890 and that is", " all"];
    const fake = createFakeFetch(() => ({ sse: [...chunks.map((content) => openAiEvent({ content })), openAiEvent({}, "stop"), DONE] }));
    const seen = collector();
    await model("openai", fake).complete(answer, { onDelta: seen.onDelta });
    expect(seen.text()).toBe("The key is [REDACTED] and that is all");
    for (const delta of seen.deltas) expect(delta.text).not.toContain("SECRE");
  });

  it("scrubs reasoning too, and releases the held tail when the stream ends", async () => {
    const fake = createFakeFetch(() => ({
      sse: [openAiEvent({ reasoning_content: "use sk-test-SECRET" }), openAiEvent({ reasoning_content: "KEY1234567890" }), openAiEvent({ content: "done" }, "stop"), DONE],
    }));
    const seen = collector();
    await model("openai", fake).complete(answer, { onDelta: seen.onDelta });
    expect(seen.reasoning()).toBe("use [REDACTED]");
    expect(seen.text()).toBe("done");
  });

  it("releases what it held back even when the stream breaks", async () => {
    const fake = createFakeFetch(() => ({ sse: [openAiEvent({ content: "almost done" })], then: "error" }));
    const seen = collector();
    await expect(model("openai", fake).complete(answer, { onDelta: seen.onDelta })).rejects.toThrow();
    expect(seen.text()).toBe("almost done");
  });
});

describe("Anthropic streaming", () => {
  const event = (name: string, data: unknown) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;
  const delta = (kind: string, field: string, value: string) => event("content_block_delta", { type: "content_block_delta", index: 0, delta: { type: kind, [field]: value } });

  it("joins text_delta, keeps thinking_delta apart, stops at message_stop", async () => {
    const fake = createFakeFetch(() => ({
      sse: [
        event("message_start", { type: "message_start" }),
        event("content_block_start", { type: "content_block_start", index: 0 }),
        delta("thinking_delta", "thinking", "Hmm. "),
        delta("thinking_delta", "thinking", "Yes."),
        delta("signature_delta", "signature", "abc"),
        delta("text_delta", "text", "The "),
        delta("text_delta", "text", "answer"),
        event("ping", { type: "ping" }),
        event("message_delta", { type: "message_delta" }),
        event("message_stop", { type: "message_stop" }),
        "data: ignored after the end\n\n",
      ],
    }));
    const seen = collector();
    const reply = await model("anthropic", fake).complete(answer, { onDelta: seen.onDelta });
    expect(reply.text).toBe("The answer");
    expect(reply.reasoning).toBe("Hmm. Yes.");
    expect((fake.calls[0]!.body as { stream?: boolean }).stream).toBe(true);
    expect(fake.calls[0]!.headers["x-api-key"]).toBe(KEY);
  });

  it("reports an error event, and reads thinking blocks of a one-piece reply", async () => {
    const failing = createFakeFetch(() => ({ sse: [event("error", { type: "error", error: { type: "overloaded_error", message: "m" } })] }));
    await expect(model("anthropic", failing).complete(answer, { onDelta: () => undefined })).rejects.toThrow(/overloaded_error/);
    const plain = createFakeFetch(() => ({ json: { content: [{ type: "thinking", thinking: "t" }, { type: "text", text: "visible" }] } }));
    const reply = await model("anthropic", plain).complete(answer, { onDelta: () => undefined });
    expect(reply).toMatchObject({ text: "visible", reasoning: "t" });
  });
});

describe("Gemini is not streamed", () => {
  it("is called in one piece even when someone listens", async () => {
    const fake = createFakeFetch(() => ({ json: { candidates: [{ content: { parts: [{ text: "hi" }] } }] } }));
    const reply = await model("gemini", fake).complete(answer, { onDelta: () => undefined });
    expect(reply.text).toBe("hi");
    expect(fake.calls[0]!.url).toContain(":generateContent");
    expect((fake.calls[0]!.body as { stream?: boolean }).stream).toBeUndefined();
  });
});

describe("readStreamEvent", () => {
  it("returns nothing for events it does not use", () => {
    expect(readStreamEvent("openai", null, "{}")).toEqual({});
    expect(readStreamEvent("openai", null, '{"error":{"message":"x"}}')).toEqual({ error: "error" });
    expect(readStreamEvent("anthropic", null, '{"type":"content_block_delta","delta":{"type":"input_json_delta"}}')).toEqual({});
    expect(readStreamEvent("anthropic", "message_stop", "{}")).toEqual({ done: true, last: true });
    expect(readStreamEvent("anthropic", "weird", "[1]")).toEqual({});
    expect(readStreamEvent("anthropic", null, "not json")).toEqual({});
  });
});
