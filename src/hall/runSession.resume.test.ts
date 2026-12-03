import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { createCouncilServer, openAiEvent, openAiUser, type FakeReply } from "@/testing/fakeFetch";
import { memoryStorage } from "@/testing/memoryStorage";
import { testConfig, type ModelSpec } from "@/testing/testConfig";
import { KeyVault } from "@/vault/keyVault";
import { buildResultView } from "./resultView.ts";
import { runSession } from "./runSession.ts";
import { wasStopped } from "./stopped.ts";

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

/** A server whose calls that match `prompt` start streaming and never end; the others answer at once. */
function hanging(prompt: string, from: number) {
  let hit = 0;
  return createCouncilServer({
    answer: (n) => `answer ${n}`,
    override: (_call, user): FakeReply | undefined => {
      if (!user.includes(prompt)) return undefined;
      hit += 1;
      return hit < from ? undefined : { sse: [openAiEvent({ content: "half" })], then: "hang" };
    },
  });
}

describe("resuming a session", () => {
  it("goes on from a stopped record: same sid, kept answers, only the missing calls", async () => {
    const { vault, config } = setup();
    const controller = new AbortController();
    let seen = 0;
    const stopped = await runSession({
      config,
      question: "Close the street?",
      vault,
      fetch: hanging("Write your own answer", 3).fetch,
      seed: 5,
      signal: controller.signal,
      retryDelayMs: 0,
      onProgress: (event) => {
        if (event.type === "call.completed" && (seen += 1) === 2) controller.abort();
      },
    });
    expect(stopped.status).toBe("failed");
    expect(wasStopped(stopped.events)).toBe(true);
    const kept = stopped.events.filter((event) => event.type === "answer.submitted").map((event) => event.seat);
    expect(kept).toHaveLength(2);

    const again = createCouncilServer({ answer: (n) => `answer ${n}` });
    const seqSeen: number[] = [];
    const record = await runSession({
      config,
      question: "Close the street?",
      vault,
      fetch: again.fetch,
      resume: stopped,
      retryDelayMs: 0,
      onEvent: (event) => seqSeen.push(event.seq),
    });
    expect(record.sid).toBe(stopped.sid);
    expect(record.createdAt).toBe(stopped.createdAt);
    expect(record.status).toBe("completed");
    expect(wasStopped(record.events)).toBe(false);
    expect(buildResultView(record.events).status).toBe("completed");
    // The seats that had answered are not asked their first question again.
    expect(again.calls.filter((call) => openAiUser(call).includes("Write your own answer"))).toHaveLength(1);
    // The listener hears only the new events, and seq goes on from the old log.
    expect(Math.min(...seqSeen)).toBe(stopped.events.at(-1)!.seq + 1);
    expect(record.events.slice(0, stopped.events.length)).toEqual(stopped.events);
    // The stored log keeps core events only, so seq has gaps; it still only rises.
    const seqs = record.events.map((event) => event.seq);
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
    expect(new Set(seqs).size).toBe(seqs.length);
  });

  it("can be stopped again, and the second stop reads as a stop", async () => {
    const { vault, config } = setup();
    const first = new AbortController();
    let seen = 0;
    const stopped = await runSession({
      config,
      question: "Close the street?",
      vault,
      fetch: hanging("Write your own answer", 3).fetch,
      seed: 5,
      signal: first.signal,
      onProgress: (event) => {
        if (event.type === "call.completed" && (seen += 1) === 2) first.abort();
      },
    });
    const second = new AbortController();
    const again = await runSession({
      config,
      question: "Close the street?",
      vault,
      fetch: hanging("Score every other answer", 1).fetch,
      resume: stopped,
      signal: second.signal,
      onProgress: (event) => {
        if (event.type === "call.started" && event.phase === "critique") queueMicrotask(() => second.abort());
      },
    });
    expect(again.status).toBe("failed");
    expect(wasStopped(again.events)).toBe(true);
    expect(again.events.filter((event) => event.type === "session.resumed")).toHaveLength(1);
    expect(again.events.filter((event) => event.type === "session.failed")).toHaveLength(2);
  });
});
