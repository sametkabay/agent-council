import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { createCouncilServer, openAiEvent, openAiUser, type FakeReply } from "@/testing/fakeFetch";
import { memoryStorage } from "@/testing/memoryStorage";
import { testConfig, type ModelSpec } from "@/testing/testConfig";
import { KeyVault } from "@/vault/keyVault";
import { buildResultView } from "./resultView.ts";
import { runSession } from "./runSession.ts";
import { answerProgress, wasStopped } from "./stopped.ts";

function setup() {
  const vault = new KeyVault(memoryStorage(), memoryStorage());
  vault.set("openai", "key-openai-aaaaaaaa", false);
  const config = testConfig({
    agentCount: 3,
    seats: [0, 1, 2].map((index) => ({ provider: "openai", model: `typed-${index}` }) as ModelSpec),
    referee: "none",
  });
  return { vault, config };
}

describe("stopping a session", () => {
  it("keeps the answers that finished, ends as a failed record, and reads as stopped", async () => {
    const { vault, config } = setup();
    const controller = new AbortController();
    let answerCalls = 0;
    const server = createCouncilServer({
      answer: (n) => `answer ${n}`,
      // The third seat's answer starts and never ends: this is the one the user cuts short.
      override: (_call, user): FakeReply | undefined => {
        if (!user.includes("Write your own answer")) return undefined;
        answerCalls += 1;
        if (answerCalls < 3) return undefined;
        return { sse: [openAiEvent({ content: "half an ans" })], then: "hang" };
      },
    });
    let seen = 0;
    const record = await runSession({
      config,
      question: "Close the street?",
      vault,
      fetch: server.fetch,
      seed: 5,
      signal: controller.signal,
      onProgress: (event) => {
        if (event.type === "call.completed" && (seen += 1) === 2) controller.abort();
      },
    });
    expect(record.status).toBe("failed");
    // The open SSE request itself is cut: its fetch signal is aborted, so the browser closes the stream.
    const open = server.calls.filter((call) => openAiUser(call).includes("Write your own answer"));
    expect(open).toHaveLength(3);
    expect(open[2]?.signal?.aborted).toBe(true);
    expect(wasStopped(record.events)).toBe(true);
    expect(answerProgress(record.events)).toEqual({ done: 2, total: 3 });
    const view = buildResultView(record.events);
    expect(view.stopped).toBe(true);
    expect(view.completed).toHaveLength(2);
    expect(view.failedSeat).toBeNull();
    // The call cut by the stop is recorded once: no call.retry and no second attempt (a "0 ms" retry).
    expect(record.events.filter((event) => event.type === "call.retry")).toHaveLength(0);
    expect(record.events.filter((event) => event.call === "answer.1.2" && event.type === "call.started")).toHaveLength(1);
    expect(record.events.filter((event) => event.call === "answer.1.2" && event.type === "call.failed")).toHaveLength(1);
  });
});
