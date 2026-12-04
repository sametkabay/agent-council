import { createMockStream } from "@zibby-run/app-kit/mock";
import { describe, expect, it } from "vitest";
import type { CouncilProfile } from "@/core/config";
import { createZibbyModel } from "./zibbyClient.ts";

const profile: CouncilProfile = {
  id: "seat-0",
  label: "A",
  kind: "http",
  provider: "anthropic",
  model: "claude-haiku-4-5-20251001",
  keyRef: "anthropic",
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
    const reply = await client.complete(
      {
        phase: "answer",
        round: 1,
        seat: 0,
        question: "Hi?",
        prompt: "Say hello.",
      },
      { onDelta: (d) => { if (d.text) deltas.push(d.text); } },
    );
    expect(reply.text).toContain("Hello from the mock");
    expect(deltas.join("")).toContain("Hello");
  });

  it("maps credit errors into a non-retryable provider failure", async () => {
    const client = createZibbyModel({
      profiles: [profile],
      seats: ["seat-0"],
      stream: async () => {
        const { ZibbyAiError } = await import("@zibby-run/app-kit");
        throw new ZibbyAiError("insufficient_credits", "no credits");
      },
    });
    await expect(
      client.complete({
        phase: "answer",
        round: 1,
        seat: 0,
        question: "Hi?",
        prompt: "Say hello.",
      }),
    ).rejects.toMatchObject({
      message: "Not enough Zibby credits for this call.",
      retryable: false,
    });
  });
});
