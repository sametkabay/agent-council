import { afterEach, describe, expect, it, vi } from "vitest";
import type { CouncilProfile } from "@/core/config";
import type { ModelRequest } from "@/core/types";
import { createHttpModel, type ProviderError } from "./client.ts";

const answer: ModelRequest = { phase: "answer", round: 1, seat: 0, question: "Q?", prompt: "Question: Q?" };
const profile: CouncilProfile = { id: "seat-1", kind: "http", provider: "openai", model: "m" };

/** An open event stream that sends one piece and then nothing, until the request is aborted. */
function silentStream(): typeof fetch {
  return ((_url: unknown, init?: RequestInit) => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          new TextEncoder().encode(`data: ${JSON.stringify({ choices: [{ delta: { content: "Hi " } }] })}\n\n`),
        );
        init?.signal?.addEventListener("abort", () => controller.error(new DOMException("aborted", "AbortError")));
      },
    });
    return Promise.resolve(new Response(body, { headers: { "content-type": "text/event-stream" } }));
  }) as typeof fetch;
}

function setup(deadAfterMs = 30_000) {
  let resume: ((away: { hiddenAt: number }) => void) | null = null;
  const unsubscribed = vi.fn();
  const onDeadStream = vi.fn();
  const client = createHttpModel({
    profiles: [profile],
    seats: ["seat-1"],
    getKey: () => "sk-test-FAKEKEY",
    fetch: silentStream(),
    deadAfterMs,
    onDeadStream,
    onResume: (listener) => {
      resume = listener;
      return unsubscribed;
    },
  });
  return { client, resume: (away: { hiddenAt: number }) => resume?.(away), unsubscribed, onDeadStream };
}

afterEach(() => vi.useRealTimers());

describe("a stream that went silent while the tab was hidden", () => {
  it("ends as a retryable failure when the tab comes back", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { client, resume, unsubscribed, onDeadStream } = setup();
    const pending = client.complete(answer, { onDelta: () => undefined });
    const caught = pending.catch((error: unknown) => error as ProviderError);
    await new Promise((r) => setTimeout(r, 20));
    const hiddenAt = Date.now() + 1;
    vi.setSystemTime(Date.now() + 120_000);
    resume({ hiddenAt });
    const error = (await caught) as ProviderError;
    expect(error.message).toMatch(/tab was hidden/);
    expect(error.retryable).toBe(true);
    expect(onDeadStream).toHaveBeenCalledTimes(1);
    expect(unsubscribed).toHaveBeenCalled();
  });

  it("leaves a stream alone that spoke after the tab was hidden or is still fresh", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { client, resume, onDeadStream } = setup();
    let settled = false;
    const pending = client.complete(answer, { onDelta: () => undefined }).catch(() => undefined).finally(() => (settled = true));
    await new Promise((r) => setTimeout(r, 20));
    // Hidden only briefly: the last piece is newer than the threshold.
    vi.setSystemTime(Date.now() + 5_000);
    resume({ hiddenAt: Date.now() - 4_000 });
    // Spoke after the tab was hidden: it is alive.
    vi.setSystemTime(Date.now() + 120_000);
    resume({ hiddenAt: Date.now() - 200_000 });
    await new Promise((r) => setTimeout(r, 20));
    expect(settled).toBe(false);
    expect(onDeadStream).not.toHaveBeenCalled();
    void pending;
  });

  it("does not turn the user's stop into a retry", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { client, resume } = setup();
    const stop = new AbortController();
    const caught = client.complete(answer, { onDelta: () => undefined, signal: stop.signal }).catch((e: unknown) => e as ProviderError);
    await new Promise((r) => setTimeout(r, 20));
    stop.abort();
    const error = (await caught) as ProviderError;
    expect(error.message).toBe("Cancelled");
    expect(error.retryable).toBe(false);
    resume({ hiddenAt: 0 });
  });
});
