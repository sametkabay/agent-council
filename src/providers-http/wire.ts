import type { AuthMode, ProviderId } from "@/core/config";
import { effectiveAuth, PROVIDERS } from "./providers.ts";

/** One provider call, ready for `fetch`. Only this file knows how providers differ. */
export interface WireRequest {
  url: string;
  headers: Record<string, string>;
  body: unknown;
}

export interface WireInput {
  provider: ProviderId;
  model: string;
  /** Empty when the endpoint takes no key (`auth: "none"`). */
  apiKey: string;
  baseUrl?: string | undefined;
  /** Only read for OpenAI-compatible providers. */
  auth?: AuthMode | undefined;
  /** Extra headers (name to value). They never override a header this file sets. */
  headers?: Readonly<Record<string, string>> | undefined;
  system: string;
  user: string;
  /** Caps the reply. Used by the one-token connection test. */
  maxTokens?: number | undefined;
  /** Ask for a server-sent-event reply. Gemini is not streamed: its request is unchanged. */
  stream?: boolean | undefined;
}

const ANTHROPIC_VERSION = "2023-06-01";
const ANTHROPIC_MAX_TOKENS = 4096;

function trimSlash(url: string): string {
  return url.replace(/\/+$/, "");
}

/** `base` first, then each extra header whose name is not already taken (case-insensitive). */
function withExtras(
  base: Record<string, string>,
  extras: Readonly<Record<string, string>> | undefined,
): Record<string, string> {
  const out = { ...base };
  const taken = new Set(Object.keys(out).map((name) => name.toLowerCase()));
  for (const [name, value] of Object.entries(extras ?? {})) {
    if (taken.has(name.toLowerCase())) continue;
    out[name] = value;
    taken.add(name.toLowerCase());
  }
  return out;
}

export function buildWire(input: WireInput): WireRequest {
  const info = PROVIDERS[input.provider];
  const base = trimSlash(input.baseUrl ?? info.baseUrl);
  if (base === "") throw new Error("This provider needs a base URL");
  const json = { "Content-Type": "application/json" };
  if (info.family === "anthropic") {
    return {
      url: `${base}/v1/messages`,
      headers: withExtras(
        {
          ...json,
          "x-api-key": input.apiKey,
          "anthropic-version": ANTHROPIC_VERSION,
          "anthropic-dangerous-direct-browser-access": "true",
        },
        input.headers,
      ),
      body: {
        model: input.model,
        max_tokens: input.maxTokens ?? ANTHROPIC_MAX_TOKENS,
        system: input.system,
        messages: [{ role: "user", content: input.user }],
        ...(input.stream === true ? { stream: true } : {}),
      },
    };
  }
  if (info.family === "gemini") {
    // The key goes in a header, never in the URL, so it cannot leak through an error message.
    return {
      url: `${base}/models/${encodeURIComponent(input.model)}:generateContent`,
      headers: withExtras({ ...json, "x-goog-api-key": input.apiKey }, input.headers),
      body: {
        systemInstruction: { parts: [{ text: input.system }] },
        contents: [{ role: "user", parts: [{ text: input.user }] }],
        ...(input.maxTokens === undefined ? {} : { generationConfig: { maxOutputTokens: input.maxTokens } }),
      },
    };
  }
  // OpenAI proper and every OpenAI-compatible endpoint share the chat-completions shape.
  const auth = info.family === "openai" ? "bearer" : effectiveAuth(input.provider, input.auth);
  const keyHeader: Record<string, string> =
    auth === "none" ? {} : auth === "x-api-key" ? { "x-api-key": input.apiKey } : { Authorization: `Bearer ${input.apiKey}` };
  // OpenAI's newer models refuse `max_tokens`; compatible servers do not know the new name.
  const cap =
    input.maxTokens === undefined
      ? {}
      : info.family === "openai"
        ? { max_completion_tokens: input.maxTokens }
        : { max_tokens: input.maxTokens };
  return {
    url: `${base}/chat/completions`,
    headers: withExtras({ ...json, ...keyHeader }, input.headers),
    body: {
      model: input.model,
      ...cap,
      ...(input.stream === true ? { stream: true } : {}),
      messages: [
        { role: "system", content: input.system },
        { role: "user", content: input.user },
      ],
    },
  };
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function openAiText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part) => (typeof part === "string" ? part : String(record(part).text ?? "")))
    .join("");
}

/** The answer text of a provider response. Reasoning parts are left out. */
export function readWire(provider: ProviderId, raw: unknown): string {
  const data = record(raw);
  const family = PROVIDERS[provider].family;
  if (family === "anthropic") {
    const blocks = Array.isArray(data.content) ? data.content : [];
    return blocks
      .map((block) => record(block))
      .filter((block) => block.type === "text")
      .map((block) => String(block.text ?? ""))
      .join("");
  }
  if (family === "gemini") {
    const candidates = Array.isArray(data.candidates) ? data.candidates : [];
    const content = record(record(candidates[0]).content);
    const parts = Array.isArray(content.parts) ? content.parts : [];
    return parts
      .map((part) => record(part))
      .filter((part) => part.thought !== true && typeof part.text === "string")
      .map((part) => part.text as string)
      .join("");
  }
  const choices = Array.isArray(data.choices) ? data.choices : [];
  return openAiText(record(record(choices[0]).message).content);
}

/** The reasoning a finished (non-streamed) response carries, or an empty string. */
export function readReasoning(provider: ProviderId, raw: unknown): string {
  const data = record(raw);
  const family = PROVIDERS[provider].family;
  if (family === "anthropic") {
    const blocks = Array.isArray(data.content) ? data.content : [];
    return blocks
      .map((block) => record(block))
      .filter((block) => block.type === "thinking" && typeof block.thinking === "string")
      .map((block) => block.thinking as string)
      .join("");
  }
  if (family === "gemini") return "";
  const choices = Array.isArray(data.choices) ? data.choices : [];
  return reasoningField(record(record(choices[0]).message));
}

/** `reasoning_content` (DeepSeek, LiteLLM, vLLM) or `reasoning` (OpenRouter, Ollama) of a message or delta. */
function reasoningField(holder: Record<string, unknown>): string {
  for (const name of ["reasoning_content", "reasoning"]) {
    const value = holder[name];
    if (typeof value === "string" && value !== "") return value;
  }
  return "";
}

/** What one streamed event adds to the reply. */
export interface StreamStep {
  text?: string;
  reasoning?: string;
  /** The provider said the reply is complete (`[DONE]`, a `finish_reason`, `message_stop`). */
  done?: boolean;
  /** Nothing more is needed from the stream (`[DONE]`, `message_stop`): the reader can stop. */
  last?: boolean;
  /** The provider reported an error inside the stream. Never includes the provider's text. */
  error?: string;
}

/**
 * Reads one server-sent event of a streamed reply. An event that is not JSON, or that says nothing
 * we use (a ping, a usage tally), adds nothing.
 */
export function readStreamEvent(provider: ProviderId, name: string | null, data: string): StreamStep {
  const family = PROVIDERS[provider].family;
  if (family !== "anthropic" && data.trim() === "[DONE]") return { done: true, last: true };
  let parsed: unknown;
  try {
    parsed = JSON.parse(data);
  } catch {
    return {};
  }
  const body = record(parsed);
  if (family === "anthropic") {
    const type = typeof body.type === "string" ? body.type : name;
    if (type === "error") return { error: String(record(body.error).type ?? "error") };
    if (type === "message_stop") return { done: true, last: true };
    if (type !== "content_block_delta") return {};
    const delta = record(body.delta);
    if (delta.type === "text_delta" && typeof delta.text === "string") return { text: delta.text };
    if (delta.type === "thinking_delta" && typeof delta.thinking === "string") return { reasoning: delta.thinking };
    return {};
  }
  if (body.error !== undefined && body.error !== null) {
    const code = record(body.error).code ?? record(body.error).type;
    return { error: typeof code === "string" || typeof code === "number" ? String(code) : "error" };
  }
  const choices = Array.isArray(body.choices) ? body.choices : [];
  const choice = record(choices[0]);
  const delta = record(choice.delta);
  const step: StreamStep = {};
  const text = openAiText(delta.content);
  if (text !== "") step.text = text;
  const reasoning = reasoningField(delta);
  if (reasoning !== "") step.reasoning = reasoning;
  if (typeof choice.finish_reason === "string" && choice.finish_reason !== "") step.done = true;
  return step;
}
