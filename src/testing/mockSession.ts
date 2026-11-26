import { runCouncil } from "@/core/engine";
import { createMockModel } from "@/core/mockModel";
import { redactEvent } from "@/core/redact";
import type { ModelClient } from "@/core/types";

export const SAMPLE_QUESTION = "Should a small team try a four-day work week?";

/**
 * Builds the test fixture `src/testing/mock-session.json`. It is the real engine against the mock
 * model with fixed clocks, plus one failed call that retries and one reply that needs a parse
 * repair, so the inspector has something to show. No network, no key. The shipped demo
 * (`src/demo/sample-session.json`) is a real recording made by `scripts/record-demo.ts`; this mock
 * session stays as a deterministic fixture. `UPDATE_SAMPLE=1 npm test` rewrites it.
 */
export async function buildSampleRecording() {
  const mock = createMockModel(7);
  let failedOnce = false;
  const model: ModelClient = {
    async complete(request) {
      if (request.phase === "critique" && request.round === 1 && request.seat === 0 && !failedOnce) {
        failedOnce = true;
        throw new Error("simulated provider timeout");
      }
      const reply = await mock.complete(request);
      if (request.phase === "revise" && request.seat === 1 && request.round === 2 && !request.repair) {
        return { text: reply.text };
      }
      return reply;
    },
  };
  let wall = 0;
  let mono = 0;
  const result = await runCouncil(
    {
      question: SAMPLE_QUESTION,
      agentCount: 3,
      rounds: 2,
      seed: 7,
      hakemProfileId: "demo-referee",
      summarizeOverChars: 60,
    },
    model,
    {
      sid: "01JD0000000000000000SAMPLE",
      now: () => 1_700_000_000_000 + (wall += 40),
      monotonic: () => (mono += 260),
      maxRetries: 1,
    },
  );
  return {
    kind: "agent-council/demo-session" as const,
    v: 1 as const,
    generatedWith: "mock model, seed 7, 3 seats, 2 rounds, one retried call, one parse repair",
    note: "Played from this file only: the replay never calls a provider. Test fixture only; the shipped demo is a real recording.",
    events: result.events.filter((event) => event.cls === "core").map((event) => redactEvent(event)),
  };
}
