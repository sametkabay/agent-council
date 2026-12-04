import { ZibbyAiError } from "@zibby-run/app-kit";
import { createMockStream } from "@zibby-run/app-kit/mock";
import { describe, expect, it, vi } from "vitest";
import type { CouncilProfile } from "@/core/config";
import { runCouncil } from "@/core/engine.ts";
import { createMockModel } from "@/core/mockModel.ts";
import type { ModelClient } from "@/core/types.ts";
import { createZibbyModel } from "./zibbyClient.ts";

const profile: CouncilProfile = {
  id: "seat-0",
  label: "A",
  kind: "http",
  provider: "anthropic",
  model: "claude-haiku-4-5-20251001",
  keyRef: "anthropic",
};

const answer = {
  phase: "answer" as const,
  round: 1,
  seat: 0,
  question: "Hi?",
  prompt: "Say hello.",
};

describe("createZibbyModel", () => {
  it("streams a reply through App Kit without a visitor key", async () => {
    const stream = createMockStream({
      cannedAnswer: () => "Hello from the mock.",
      quoteFor: () => 1,
    });
    const client = createZibbyModel({
      profiles: [profile],
      seats: ["seat-0"],
      stream: stream as typeof import("@zibby-run/app-kit").streamZibbyAi,
    });
    const deltas: string[] = [];
    const reply = await client.complete(answer, {
      onDelta: (d) => {
        if (d.text) deltas.push(d.text);
      },
    });
    expect(reply.text).toContain("Hello from the mock");
    expect(deltas.join("")).toContain("Hello");
    expect(reply.usage).toBeUndefined();
    expect(reply.reasoning).toBeUndefined();
  });

  it("rejects a truncated stream without a terminal charge frame", async () => {
    const client = createZibbyModel({
      profiles: [profile],
      seats: ["seat-0"],
      stream: async (_req, opts) => {
        opts?.onDelta?.("Half an ans");
        return {
          text: "Half an ans",
          model: null,
          stopReason: null,
          images: [],
          terminal: null,
          chargeKnown: false,
          requestId: "r1",
        };
      },
    });
    await expect(client.complete(answer)).rejects.toMatchObject({
      message: "The stream ended before the reply was complete",
      retryable: true,
    });
  });

  it("rejects a mid-stream error that still ends with a zibby terminal (stopReason null)", async () => {
    const client = createZibbyModel({
      profiles: [profile],
      seats: ["seat-0"],
      stream: async (_req, opts) => {
        opts?.onDelta?.("Half");
        return {
          text: "Half",
          model: "claude-haiku-4-5-20251001",
          stopReason: null,
          images: [],
          terminal: { charged_cr: 0, balance_cr: 10 },
          chargeKnown: true,
          requestId: "r-half-err",
        };
      },
    });
    await expect(client.complete(answer)).rejects.toMatchObject({
      message: "The stream ended before the reply was complete",
      retryable: true,
    });
  });

  it("rejects a terminal-only result with empty text", async () => {
    const client = createZibbyModel({
      profiles: [profile],
      seats: ["seat-0"],
      stream: async () => ({
        text: "",
        model: "claude-haiku-4-5-20251001",
        stopReason: "end_turn",
        images: [],
        terminal: { charged_cr: 1, balance_cr: 9 },
        chargeKnown: true,
        requestId: "r-empty",
      }),
    });
    await expect(client.complete(answer)).rejects.toMatchObject({
      message: "The stream ended before the reply was complete",
      retryable: true,
    });
  });

  it("rejects a terminal result with text but no stop reason", async () => {
    const client = createZibbyModel({
      profiles: [profile],
      seats: ["seat-0"],
      stream: async () => ({
        text: "Half",
        model: "claude-haiku-4-5-20251001",
        stopReason: null,
        images: [],
        terminal: { charged_cr: 1, balance_cr: 9 },
        chargeKnown: true,
        requestId: "r-nostop",
      }),
    });
    await expect(client.complete(answer)).rejects.toMatchObject({
      message: "The stream ended before the reply was complete",
      retryable: true,
    });
  });

  it("rejects a provider error stream that resolves empty without a terminal", async () => {
    const client = createZibbyModel({
      profiles: [profile],
      seats: ["seat-0"],
      stream: async () => ({
        text: "",
        model: null,
        stopReason: null,
        images: [],
        terminal: null,
        chargeKnown: false,
        requestId: "r2",
      }),
    });
    await expect(client.complete(answer)).rejects.toMatchObject({
      message: "The stream ended before the reply was complete",
      retryable: true,
    });
  });

  it("engine retries when assertComplete rejects an incomplete kit result", async () => {
    let attempts = 0;
    const profiles: CouncilProfile[] = [0, 1, 2].map((i) => ({
      ...profile,
      id: `seat-${i}`,
      label: String.fromCharCode(65 + i),
    }));
    const incomplete = createZibbyModel({
      profiles,
      seats: profiles.map((p) => p.id),
      stream: async () => ({
        text: "Half",
        model: "claude-haiku-4-5-20251001",
        stopReason: null,
        images: [],
        terminal: { charged_cr: 0, balance_cr: 10 },
        chargeKnown: true,
        requestId: "retry-half",
      }),
    });
    const mock = createMockModel(1);
    const client: ModelClient = {
      async complete(request, hooks) {
        attempts += 1;
        // First attempt goes through the Zibby adapter (retryable incomplete stream); later
        // attempts use the deterministic mock so critique/revise parse cleanly.
        if (attempts === 1) return incomplete.complete(request, hooks);
        return mock.complete(request, hooks);
      },
    };
    const result = await runCouncil(
      { question: "Why is the sky blue?", agentCount: 3, rounds: 2, seed: 1, hakemProfileId: null },
      client,
      {
        sid: "01JD0000000000000000000ZIB",
        maxRetries: 1,
        retryDelayMs: 0,
        sleep: async () => undefined,
        now: () => 1_700_000_000_000,
        monotonic: () => 1,
      },
    );
    expect(result.events.filter((event) => event.type === "call.retry")).toHaveLength(1);
    expect(attempts).toBeGreaterThan(1);
    expect(result.winnerSeat).toBeGreaterThanOrEqual(0);
  });

  it("maps credit errors into a non-retryable failure that names HTTP status and /credits", async () => {
    const client = createZibbyModel({
      profiles: [profile],
      seats: ["seat-0"],
      stream: async () => {
        throw new ZibbyAiError("insufficient_credits", "no credits", { status: 402 });
      },
    });
    await expect(client.complete(answer)).rejects.toMatchObject({
      message: expect.stringMatching(/HTTP 402:.*credits.*\/credits/i),
      status: 402,
      retryable: false,
    });
  });

  it("asks and retries session_cap_reached with capAck when confirmed", async () => {
    const stream = vi
      .fn()
      .mockRejectedValueOnce(new ZibbyAiError("session_cap_reached", "cap", { status: 402, details: { spent_cr: 10, cap_cr: 10 } }))
      .mockResolvedValueOnce({
        text: "After the cap.",
        model: "claude-haiku-4-5-20251001",
        stopReason: "end_turn",
        images: [],
        terminal: { charged_cr: 1, balance_cr: 9 },
        chargeKnown: true,
        requestId: "r3",
      });
    const confirm = vi.fn().mockResolvedValue(true);
    const client = createZibbyModel({
      profiles: [profile],
      seats: ["seat-0"],
      stream: stream as typeof import("@zibby-run/app-kit").streamZibbyAi,
      confirmSessionCap: confirm,
    });
    const reply = await client.complete(answer);
    expect(reply.text).toContain("After the cap");
    expect(confirm).toHaveBeenCalledWith({ spentCr: 10, capCr: 10 });
    expect(stream.mock.calls[1]?.[1]).toMatchObject({ capAck: true });
  });

  it("does not retry session_cap_reached when the person declines", async () => {
    const client = createZibbyModel({
      profiles: [profile],
      seats: ["seat-0"],
      stream: async () => {
        throw new ZibbyAiError("session_cap_reached", "cap", { status: 402 });
      },
      confirmSessionCap: async () => false,
    });
    await expect(client.complete(answer)).rejects.toMatchObject({
      message: expect.stringMatching(/spending cap/i),
      retryable: false,
    });
  });

  it.each([true, false])("asks once for parallel calls at the cap and applies the answer to all (%s)", async (ok) => {
    const stream = vi.fn(async (_request: unknown, init?: { capAck?: boolean }) => {
      if (!init?.capAck) throw new ZibbyAiError("session_cap_reached", "cap", { status: 402 });
      return {
        text: "After the cap.",
        model: "claude-haiku-4-5-20251001",
        stopReason: "end_turn",
        images: [],
        terminal: { charged_cr: 1, balance_cr: 9 },
        chargeKnown: true,
        requestId: "r4",
      };
    });
    let answerCap: (value: boolean) => void = () => {};
    const confirm = vi.fn(() => new Promise<boolean>((resolve) => (answerCap = resolve)));
    const client = createZibbyModel({
      profiles: [profile],
      seats: ["seat-0"],
      stream: stream as unknown as typeof import("@zibby-run/app-kit").streamZibbyAi,
      confirmSessionCap: confirm,
    });
    const calls = Promise.allSettled([client.complete(answer), client.complete(answer), client.complete(answer)]);
    await vi.waitFor(() => expect(stream).toHaveBeenCalledTimes(3));
    // Let every rejected call reach the question before it is answered.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(confirm).toHaveBeenCalledTimes(1);
    answerCap(ok);
    const results = await calls;
    expect(results.map((result) => result.status)).toEqual(Array(3).fill(ok ? "fulfilled" : "rejected"));
    expect(stream.mock.calls.filter(([, init]) => init?.capAck)).toHaveLength(ok ? 3 : 0);
    expect(confirm).toHaveBeenCalledTimes(1);
  });

  it("maps a cancelled signal to a non-retryable Cancelled error", async () => {
    const abort = new AbortController();
    abort.abort();
    const client = createZibbyModel({
      profiles: [profile],
      seats: ["seat-0"],
      stream: async () => {
        throw Object.assign(new Error("aborted"), { name: "AbortError" });
      },
    });
    await expect(client.complete(answer, { signal: abort.signal })).rejects.toMatchObject({
      message: "Cancelled",
      retryable: false,
    });
  });

  it("maps a TimeoutError to Timed out after Ns", async () => {
    const client = createZibbyModel({
      profiles: [profile],
      seats: ["seat-0"],
      timeoutMs: 5_000,
      stream: async () => {
        throw Object.assign(new Error("timed out"), { name: "TimeoutError" });
      },
    });
    await expect(client.complete(answer)).rejects.toMatchObject({
      message: "Timed out after 5s",
      retryable: true,
    });
  });

  it("maps a kit network error after the timeout signal aborts to Timed out", async () => {
    const client = createZibbyModel({
      profiles: [profile],
      seats: ["seat-0"],
      timeoutMs: 30,
      stream: async (_req, opts) => {
        await new Promise<void>((_, reject) => {
          opts?.signal?.addEventListener("abort", () => {
            reject(new ZibbyAiError("network", "Could not reach the AI service."));
          });
        });
        return {
          text: "",
          model: null,
          stopReason: null,
          images: [],
          terminal: null,
          chargeKnown: false,
          requestId: null,
        };
      },
    });
    await expect(client.complete(answer)).rejects.toMatchObject({
      message: expect.stringMatching(/^Timed out after /),
    });
  });

  it("redacts key-shaped fragments in streamed deltas", async () => {
    const client = createZibbyModel({
      profiles: [profile],
      seats: ["seat-0"],
      stream: async (_req, opts) => {
        opts?.onDelta?.("prefix sk-ant-secretvalue123456 suffix");
        return {
          text: "prefix sk-ant-secretvalue123456 suffix",
          model: "claude-haiku-4-5-20251001",
          stopReason: "end_turn",
          images: [],
          terminal: { charged_cr: 1, balance_cr: 99 },
          chargeKnown: true,
          requestId: "r4",
        };
      },
    });
    const deltas: string[] = [];
    const reply = await client.complete(answer, {
      onDelta: (d) => {
        if (d.text) deltas.push(d.text);
      },
    });
    expect(deltas.join("")).toContain("[REDACTED]");
    expect(deltas.join("")).not.toContain("sk-ant-secretvalue123456");
    expect(reply.text).toContain("[REDACTED]");
  });

  it("ends a silent open stream when the tab returns (onResume / onDeadStream)", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      let resume: ((away: { hiddenAt: number }) => void) | undefined;
      const onDeadStream = vi.fn();
      const client = createZibbyModel({
        profiles: [profile],
        seats: ["seat-0"],
        deadAfterMs: 30_000,
        onDeadStream,
        onResume: (listener) => {
          resume = listener;
          return () => {
            resume = undefined;
          };
        },
        stream: async (_req, opts) => {
          opts?.onDelta?.("start");
          await new Promise<void>((_, reject) => {
            opts?.signal?.addEventListener(
              "abort",
              () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })),
              { once: true },
            );
          });
          return {
            text: "start",
            model: null,
            stopReason: null,
            images: [],
            terminal: null,
            chargeKnown: false,
            requestId: null,
          };
        },
      });
      const pending = client.complete(answer, { onDelta: () => undefined });
      const caught = pending.catch((error: unknown) => error);
      await Promise.resolve();
      const hiddenAt = Date.now() + 1;
      vi.setSystemTime(Date.now() + 120_000);
      resume?.({ hiddenAt });
      await expect(caught).resolves.toMatchObject({
        message: "Connection lost while the tab was hidden",
      });
      expect(onDeadStream).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
