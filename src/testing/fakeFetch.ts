/** A fake `fetch` for tests. No test in this repo may reach a real provider. */

export interface FakeCall {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
  signal: AbortSignal | null | undefined;
}

export type FakeReply =
  | { status?: number; json: unknown }
  | { status?: number; text: string; headers?: Record<string, string> }
  | { reject: Error }
  | SseReply;

/**
 * A streamed reply: each string is one network chunk, delivered as it is (so a test can cut a line
 * or a character in two). `then` decides what follows the last chunk: the body ends (default), it
 * breaks with an error, or it stays open until the request is aborted.
 */
export interface SseReply {
  sse: Array<string | Uint8Array>;
  status?: number;
  contentType?: string;
  then?: "end" | "error" | "hang";
}

export interface FakeFetch {
  fetch: typeof fetch;
  calls: FakeCall[];
}

function headerRecord(init: HeadersInit | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  new Headers(init).forEach((value, name) => {
    out[name.toLowerCase()] = value;
  });
  return out;
}

function sseResponse(reply: SseReply, signal: AbortSignal | undefined): Response {
  const encoder = new TextEncoder();
  let index = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      const chunk = reply.sse[index];
      if (chunk !== undefined) {
        index += 1;
        controller.enqueue(typeof chunk === "string" ? encoder.encode(chunk) : chunk);
        return;
      }
      if (reply.then === "error") {
        controller.error(new TypeError("network error"));
        return;
      }
      if (reply.then === "hang") {
        return new Promise<void>((resolve) => {
          const stop = () => {
            controller.error(signal?.reason ?? new DOMException("Aborted", "AbortError"));
            resolve();
          };
          if (signal?.aborted) stop();
          else signal?.addEventListener("abort", stop, { once: true });
        });
      }
      controller.close();
    },
  });
  return new Response(body, {
    status: reply.status ?? 200,
    headers: { "content-type": reply.contentType ?? "text/event-stream" },
  });
}

/** One OpenAI-style event: `data: {...}` and the blank line that ends it. */
export function openAiEvent(delta: Record<string, unknown>, finish: string | null = null): string {
  return `data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
}

export function createFakeFetch(handler: (call: FakeCall) => FakeReply | Promise<FakeReply>): FakeFetch {
  const calls: FakeCall[] = [];
  const fake = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const call: FakeCall = {
      url: String(input),
      method: init?.method ?? "GET",
      headers: headerRecord(init?.headers),
      body: typeof init?.body === "string" ? JSON.parse(init.body) : null,
      signal: init?.signal,
    };
    calls.push(call);
    const reply = await handler(call);
    if ("reject" in reply) throw reply.reject;
    const status = reply.status ?? 200;
    if ("sse" in reply) return sseResponse(reply, init?.signal ?? undefined);
    if ("json" in reply) return new Response(JSON.stringify(reply.json), { status });
    return new Response(reply.text, { status, ...(reply.headers === undefined ? {} : { headers: reply.headers }) });
  };
  return { fetch: fake as typeof fetch, calls };
}

/** The user message of a chat-completions request. */
export function openAiUser(call: FakeCall): string {
  const body = call.body as { messages: Array<{ role: string; content: string }> };
  return body.messages.find((message) => message.role === "user")?.content ?? "";
}

export function openAiReply(text: string): FakeReply {
  return { json: { choices: [{ message: { role: "assistant", content: text } }] } };
}

export interface CouncilServerOptions {
  /** Text of the n-th answer call (0-based). */
  answer: (n: number) => string;
  /** The referee's reply for a source text. */
  referee?: (source: string, repair: boolean) => string;
  /** Replaces the reply for any call; return `undefined` to fall through. */
  override?: (call: FakeCall, user: string) => FakeReply | undefined;
}

/**
 * An OpenAI-compatible stand-in that plays every council phase from the prompt alone. Scores
 * are all 8 and every critique is accepted, so the run is deterministic.
 */
export function createCouncilServer(options: CouncilServerOptions): FakeFetch {
  let answers = 0;
  return createFakeFetch((call) => {
    const user = openAiUser(call);
    const custom = options.override?.(call, user);
    if (custom) return custom;
    if (user.includes("Shorten the answer below") || user.includes("Try again.")) {
      const source = user.split("\nAnswer:\n")[1] ?? "";
      return openAiReply(options.referee?.(source, user.includes("Try again.")) ?? "");
    }
    if (user.includes("Score every other answer")) {
      const labels = [...user.matchAll(/^Label (\w+):/gm)].map((match) => match[1]);
      const scores = labels.map((label) => ({ targetLabel: label, score: 8, issue: "fine" }));
      return openAiReply("```json\n" + JSON.stringify(scores) + "\n```");
    }
    if (user.includes("Critiques:")) {
      const labels = [...user.matchAll(/^- (\w+) score \d+:/gm)].map((match) => match[1]);
      const decisions = labels.map((label) => ({ targetLabel: label, verdict: "accept", reason: "ok" }));
      const previous = user.split("Your previous answer:\n")[1]?.split("\nCritiques:")[0] ?? "";
      return openAiReply(`DECISIONS\n${JSON.stringify(decisions)}\nANSWER\n${previous}`);
    }
    const n = answers;
    answers += 1;
    return openAiReply(options.answer(n));
  });
}
