import { describe, expect, it } from "vitest";
import type { CouncilProfile, ProviderId } from "@/core/config";
import type { ModelRequest } from "@/core/types";
import { createFakeFetch } from "@/testing/fakeFetch";
import { createHttpModel } from "./client.ts";
import { buildWire, mergeUsage, readUsage } from "./wire.ts";

const KEY = "sk-test-SECRETKEY1234567890";
const answer: ModelRequest = { phase: "answer", round: 1, seat: 0, question: "Q?", prompt: "Question: Q?" };

function model(provider: ProviderId, fake: ReturnType<typeof createFakeFetch>) {
  const profile: CouncilProfile = { id: "s", kind: "http", provider, model: "m" };
  return createHttpModel({ profiles: [profile], seats: ["s"], getKey: () => KEY, fetch: fake.fetch });
}

const listen = { onDelta: () => undefined };
const ev = (obj: unknown, name?: string) => `${name ? `event: ${name}\n` : ""}data: ${JSON.stringify(obj)}\n\n`;

describe("token usage", () => {
  it("OpenAI: reads usage from a plain body and from the final stream chunk", async () => {
    const plain = createFakeFetch(() => ({
      json: { choices: [{ message: { content: "x" } }], usage: { prompt_tokens: 10, completion_tokens: 4, total_tokens: 14, secret: KEY } },
    }));
    const a = await model("openai", plain).complete(answer);
    expect(a.usage).toEqual({ input: 10, output: 4, total: 14 });

    const streamed = createFakeFetch(() => ({
      sse: [
        ev({ choices: [{ delta: { content: "hi" } }] }),
        ev({ choices: [{ delta: {}, finish_reason: "stop" }] }),
        ev({ choices: [], usage: { prompt_tokens: 7, completion_tokens: 3 } }),
        "data: [DONE]\n\n",
      ],
    }));
    const b = await model("openai", streamed).complete(answer, listen);
    expect(b.usage).toEqual({ input: 7, output: 3, total: 10 });
    expect((streamed.calls[0]!.body as { stream_options?: unknown }).stream_options).toEqual({ include_usage: true });
  });

  it("Anthropic: input from message_start, output from message_delta; plain body too", async () => {
    const streamed = createFakeFetch(() => ({
      sse: [
        ev({ type: "message_start", message: { usage: { input_tokens: 25, output_tokens: 1 } } }, "message_start"),
        ev({ type: "content_block_delta", delta: { type: "text_delta", text: "ok" } }, "content_block_delta"),
        ev({ type: "message_delta", usage: { output_tokens: 15 } }, "message_delta"),
        ev({ type: "message_stop" }, "message_stop"),
      ],
    }));
    expect((await model("anthropic", streamed).complete(answer, listen)).usage).toEqual({ input: 25, output: 15, total: 40 });
    const plain = createFakeFetch(() => ({ json: { content: [{ type: "text", text: "x" }], usage: { input_tokens: 5, output_tokens: 2 } } }));
    expect((await model("anthropic", plain).complete(answer)).usage).toEqual({ input: 5, output: 2, total: 7 });
  });

  it("Gemini: usageMetadata, thoughts counted as output", async () => {
    const plain = createFakeFetch(() => ({
      json: { candidates: [{ content: { parts: [{ text: "x" }] } }], usageMetadata: { promptTokenCount: 9, candidatesTokenCount: 4, thoughtsTokenCount: 6, totalTokenCount: 19 } },
    }));
    const reply = await model("gemini", plain).complete(answer, listen);
    expect(reply.usage).toEqual({ input: 9, output: 10, total: 19 });
  });

  it("compatible endpoints: fills when present, stays absent and harmless when not", async () => {
    const withUsage = createFakeFetch(() => ({ json: { choices: [{ message: { content: "x" } }], usage: { prompt_tokens: 1, completion_tokens: 2 } } }));
    expect((await model("openrouter", withUsage).complete(answer)).usage).toEqual({ input: 1, output: 2, total: 3 });
    const without = createFakeFetch(() => ({ json: { choices: [{ message: { content: "x" } }] } }));
    const reply = await model("ollama", without).complete(answer);
    expect(reply.text).toBe("x");
    expect(reply.usage).toBeUndefined();
    // Compatible servers get no stream_options: some refuse unknown fields.
    const body = buildWire({ provider: "groq", model: "m", apiKey: KEY, system: "s", user: "u", stream: true }).body as Record<string, unknown>;
    expect(body.stream_options).toBeUndefined();
  });

  it("keeps only numbers: junk, negatives and strings are dropped", () => {
    expect(readUsage("openai", { usage: { prompt_tokens: "9", completion_tokens: -1, total_tokens: null } })).toBeUndefined();
    expect(readUsage("openai", { usage: { prompt_tokens: 3, extra: KEY } })).toEqual({ input: 3 });
    expect(mergeUsage({ input: 2 }, { output: 3 })).toEqual({ input: 2, output: 3, total: 5 });
  });
});
