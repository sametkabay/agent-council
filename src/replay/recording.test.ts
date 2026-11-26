import { describe, expect, it } from "vitest";
import { createMockModel } from "@/core/mockModel";
import type { ModelClient } from "@/core/types";
import { DEMO_QUESTION, findLeaks, recordDemo } from "./recording.ts";

const base = { generatedWith: "cursor-agent test-model", note: "test" };

function ticking() {
  let wall = 1_700_000_000_000;
  let mono = 0;
  return { now: () => (wall += 10), monotonic: () => (mono += 10) };
}

describe("recordDemo", () => {
  it("records a completed, valid demo-session v1 from any model client", async () => {
    const recording = await recordDemo({ ...base, model: createMockModel(7), ...ticking() });
    expect(recording.kind).toBe("agent-council/demo-session");
    expect(recording.v).toBe(1);
    expect(recording.generatedWith).toBe("cursor-agent test-model");
    expect(recording.events.length).toBeGreaterThan(20);
    const created = recording.events[0] as { data: { question: string; config: { agentCount: number; rounds: number } } };
    expect(created.data.question).toBe(DEMO_QUESTION);
    expect(created.data.config).toMatchObject({ agentCount: 3, rounds: 2 });
  });

  it("redacts keys and the home directory before it checks anything", async () => {
    const home = process.env.HOME ?? "";
    const model: ModelClient = {
      async complete(request) {
        const reply = await createMockModel(7).complete(request);
        return request.phase === "answer" && request.seat === 0
          ? { text: `${reply.text} key sk-abcdef1234567890 dir ${home}/work` }
          : reply;
      },
    };
    const recording = await recordDemo({ ...base, model });
    const text = JSON.stringify(recording);
    expect(text).not.toContain("sk-abcdef1234567890");
    expect(text).toContain("[REDACTED]");
    if (home.length > 1) expect(text).not.toContain(home);
  });

  it("refuses a recording with an e-mail address or a local path, and writes nothing", async () => {
    for (const leak of ["mail me at someone@example.com", "see /Users/someone/project"]) {
      const model: ModelClient = {
        async complete(request) {
          const reply = await createMockModel(7).complete(request);
          return request.phase === "answer" && request.seat === 1 ? { text: `${reply.text} ${leak}` } : reply;
        },
      };
      await expect(recordDemo({ ...base, model })).rejects.toThrow(/not clean/);
    }
  });

  it("refuses a session that did not complete", async () => {
    const model: ModelClient = {
      async complete() {
        throw new Error("provider down");
      },
    };
    await expect(recordDemo({ ...base, model, maxRetries: 0 })).rejects.toThrow(/provider down|failed/);
  });
});

describe("findLeaks", () => {
  it("is quiet on ordinary text and names what it found otherwise", () => {
    expect(findLeaks("Run a 12-week pilot. Ask team@ once? No.")).toEqual([]);
    expect(findLeaks("a@b.co")).toContain("email address");
    expect(findLeaks("C:\\Users\\me\\x")).toContain("local path");
    expect(findLeaks("/home/me/x")).toContain("local path");
    expect(findLeaks("Bearer abcdefghijklmnop")).toContain("secret or home path the redactor would rewrite");
  });
});
