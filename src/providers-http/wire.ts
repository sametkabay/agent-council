import type { ProviderId } from "@/core/config";
import { PROVIDERS } from "./providers.ts";

/** One provider call, ready for `fetch`. Only this file knows how providers differ. */
export interface WireRequest {
  url: string;
  headers: Record<string, string>;
  body: unknown;
}

export interface WireInput {
  provider: ProviderId;
  model: string;
  apiKey: string;
  baseUrl?: string | undefined;
  system: string;
  user: string;
}

const ANTHROPIC_VERSION = "2023-06-01";
const ANTHROPIC_MAX_TOKENS = 4096;

function trimSlash(url: string): string {
  return url.replace(/\/+$/, "");
}

export function buildWire(input: WireInput): WireRequest {
  const base = trimSlash(input.baseUrl ?? PROVIDERS[input.provider].baseUrl);
  const json = { "Content-Type": "application/json" };
  if (input.provider === "anthropic") {
    return {
      url: `${base}/v1/messages`,
      headers: {
        ...json,
        "x-api-key": input.apiKey,
        "anthropic-version": ANTHROPIC_VERSION,
        "anthropic-dangerous-direct-browser-access": "true",
      },
      body: {
        model: input.model,
        max_tokens: ANTHROPIC_MAX_TOKENS,
        system: input.system,
        messages: [{ role: "user", content: input.user }],
      },
    };
  }
  if (input.provider === "gemini") {
    // The key goes in a header, never in the URL, so it cannot leak through an error message.
    return {
      url: `${base}/models/${encodeURIComponent(input.model)}:generateContent`,
      headers: { ...json, "x-goog-api-key": input.apiKey },
      body: {
        systemInstruction: { parts: [{ text: input.system }] },
        contents: [{ role: "user", parts: [{ text: input.user }] }],
      },
    };
  }
  // OpenAI and OpenRouter share the chat-completions shape.
  return {
    url: `${base}/chat/completions`,
    headers: { ...json, Authorization: `Bearer ${input.apiKey}` },
    body: {
      model: input.model,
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
  if (provider === "anthropic") {
    const blocks = Array.isArray(data.content) ? data.content : [];
    return blocks
      .map((block) => record(block))
      .filter((block) => block.type === "text")
      .map((block) => String(block.text ?? ""))
      .join("");
  }
  if (provider === "gemini") {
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
