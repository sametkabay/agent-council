import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import type { CouncilEvent, LiveEvent } from "@/core/types";
import { createCouncilServer, openAiEvent, type FakeReply } from "@/testing/fakeFetch";
import { memoryStorage } from "@/testing/memoryStorage";
import { testConfig, type ModelSpec } from "@/testing/testConfig";
import { KeyVault } from "@/vault/keyVault";
import { exportNdjson } from "@/core/redact";
import { buildResultView } from "./resultView.ts";
import { runSession } from "./runSession.ts";

const KEY = "key-openai-aaaaaaaa";

function setup() {
  const vault = new KeyVault(memoryStorage(), memoryStorage());
  vault.set("openai", KEY, false);
  const config = testConfig({
    agentCount: 2,
    seats: [0, 1].map((index) => ({ provider: "openai", model: `typed-${index}` }) as ModelSpec),
    referee: "none",
  });
  return { vault, config };
}

/** Answer calls stream (the key is cut in two by a chunk boundary); everything else answers in one piece. */
function server() {
  return createCouncilServer({
    answer: () => "unused",
    override: (_call, user): FakeReply | undefined => {
      if (!user.includes("Write your own answer")) return undefined;
      return {
        sse: [
          openAiEvent({ reasoning_content: "Considering the " }),
          openAiEvent({ reasoning_content: `question, my key is ${KEY.slice(0, 9)}` }),
          openAiEvent({ reasoning_content: `${KEY.slice(9)}. ` }),
          openAiEvent({ content: "Close the street. " }),
          openAiEvent({ content: `Never share ${KEY.slice(0, 11)}` }),
          openAiEvent({ content: `${KEY.slice(11)} ok.` }, "stop"),
          "data: [DONE]\n\n",
        ],
      };
    },
  });
}

describe("a streamed session through runSession", () => {
  it("reports pieces live, scrubbed of the key even across a chunk boundary, and records the thought", async () => {
    const { vault, config } = setup();
    const progress: LiveEvent[] = [];
    const logged: CouncilEvent[] = [];
    const record = await runSession({
      config,
      question: "Close the street?",
      vault,
      fetch: server().fetch,
      seed: 5,
      onProgress: (event) => progress.push(event),
      onEvent: (event) => logged.push(event),
    });
    expect(record.status).toBe("completed");

    const liveDeltas = progress.filter((event) => event.type === "call.delta" && event.phase === "answer");
    expect(liveDeltas.length).toBeGreaterThan(2);
    const wire = JSON.stringify([progress, logged, record]);
    expect(wire).not.toContain(KEY);
    expect(wire).not.toContain(KEY.slice(0, 9));
    expect(wire).not.toContain(KEY.slice(9));
    expect(wire).not.toContain(KEY.slice(0, 11));
    expect(wire).not.toContain(KEY.slice(11));
    const reply = liveDeltas.filter((event) => event.call === "answer.1.0").map((event) => String(event.data.text ?? "")).join("");
    expect(reply).toBe("Close the street. Never share [REDACTED] ok.");

    const completed = record.events.find((event) => event.type === "call.completed" && event.call === "answer.1.0")!;
    expect(completed.data.reasoning).toBe("Considering the question, my key is [REDACTED].");
    expect(typeof completed.data.ttftMs).toBe("number");
    expect(typeof completed.data.latencyMs).toBe("number");
    const view = buildResultView(record.events);
    expect(view.winner?.text).toContain("[REDACTED]");

    // The stored record keeps the core events only: the thought is on them, the pieces are not.
    expect(record.events.every((event) => event.cls === "core")).toBe(true);
    expect(logged.some((event) => event.type === "call.delta")).toBe(true);
    expect(exportNdjson(record.events)).not.toContain("call.delta");
    expect(exportNdjson(record.events)).toContain("Considering the question");
  });

  it("falls back to whole replies when the provider does not stream", async () => {
    const { vault, config } = setup();
    const plain = createCouncilServer({ answer: () => "whole answer" });
    const progress: LiveEvent[] = [];
    const record = await runSession({ config, question: "Q?", vault, fetch: plain.fetch, seed: 5, onProgress: (event) => progress.push(event) });
    expect(record.status).toBe("completed");
    expect(progress.some((event) => event.type === "call.delta")).toBe(false);
    expect(record.events.some((event) => event.type === "call.completed" && "ttftMs" in event.data)).toBe(false);
  });
});
