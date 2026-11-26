import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createMockModel } from "./mockModel.ts";
import { CouncilError, runCouncil } from "./engine.ts";
import { exportNdjson } from "./redact.ts";
import type { ModelClient, ModelResponse } from "./types.ts";

const root = path.dirname(fileURLToPath(import.meta.url));
const goldenPath = path.join(root, "golden", "seed1-n3-r2.ndjson");

const base = {
  question: "Why is the sky blue?",
  agentCount: 3,
  rounds: 2,
  seed: 1,
  hakemProfileId: null,
} as const;

describe("runCouncil", () => {
  it("rejects configs outside the locked bounds", async () => {
    const model = createMockModel(1);
    await expect(runCouncil({ ...base, agentCount: 1 }, model)).rejects.toMatchObject({
      code: "agent_count",
    });
    await expect(runCouncil({ ...base, agentCount: 7 }, model)).rejects.toMatchObject({
      code: "agent_count",
    });
    await expect(runCouncil({ ...base, rounds: 1 }, model)).rejects.toMatchObject({
      code: "rounds",
    });
    await expect(runCouncil({ ...base, rounds: 5 }, model)).rejects.toMatchObject({
      code: "rounds",
    });
    await expect(runCouncil({ ...base, seed: 1.5 }, model)).rejects.toMatchObject({
      code: "seed",
    });
    await expect(runCouncil({ ...base, question: "  " }, model)).rejects.toMatchObject({
      code: "question",
    });
    await expect(
      runCouncil({ ...base, summarizeOverChars: 0 }, model),
    ).rejects.toMatchObject({ code: "summary_limit" });
    const missing = { ...base } as { hakemProfileId?: null };
    delete missing.hakemProfileId;
    await expect(runCouncil(missing as typeof base, model)).rejects.toBeInstanceOf(CouncilError);
  });

  it("runs 3 agents for 2 rounds with fake models and no self-scores", async () => {
    const result = await runCouncil(base, createMockModel(1));
    expect(result.callCount).toBe(2 * 3 * 2);
    expect(result.ordered[0]?.seat).toBe(result.winnerSeat);
    expect(result.winnerSummary).toBeNull();
    expect(result.summaryUsed).toBe(false);
    expect(result.whyEn).toContain("leads with median");
    expect(result.whyTr).toContain("medyan");
    const droppedSelf = result.events.filter(
      (event) => event.type === "score.dropped" && event.data.reason === "self",
    );
    expect(droppedSelf).toHaveLength(0);
    const scoreEvents = result.events.filter((event) => event.type === "scores.computed");
    expect(scoreEvents).toHaveLength(2);
    for (const event of scoreEvents) {
      expect(event.data.voteCount).toBe(6);
    }
    const revisions = result.events.filter((event) => event.type === "revision.submitted");
    expect(revisions.length).toBe(3);
    for (const event of revisions) {
      const decisions = event.data.decisions as Array<{ verdict: string; reason: string }>;
      expect(decisions.length).toBeGreaterThan(0);
      for (const decision of decisions) {
        expect(["accept", "partial", "reject"]).toContain(decision.verdict);
        expect(decision.reason.length).toBeGreaterThan(0);
      }
    }
    expect(result.events.at(-1)?.type).toBe("session.completed");
  });

  it("drops self-scores, unknown labels, and non-finite scores", async () => {
    const model: ModelClient = {
      async complete(request): Promise<ModelResponse> {
        if (request.phase === "answer") return { text: `answer ${request.seat}` };
        if (request.phase === "revise") return { text: "", decisions: [] };
        if (request.phase === "score") {
          return {
            text: "",
            scores: [
              { targetLabel: request.ownLabel ?? "A", score: 10, issue: "self" },
              { targetLabel: "Z", score: 9, issue: "unknown" },
              { targetLabel: request.targets?.[0]?.label ?? "A", score: Number.NaN, issue: "bad" },
              {
                targetLabel: request.targets?.[1]?.label ?? "B",
                score: 0,
                issue: "",
              },
            ],
          };
        }
        return { text: "nope" };
      },
    };
    const result = await runCouncil({ ...base, agentCount: 3, rounds: 2 }, model);
    const reasons = result.events
      .filter((event) => event.type === "score.dropped")
      .map((event) => event.data.reason);
    expect(reasons).toContain("self");
    expect(reasons).toContain("unknown_label");
    expect(reasons).toContain("bad_score");
    const kept = result.events.find((event) => event.type === "scores.computed");
    expect(kept?.data.voteCount).toBe(3);
    const revision = result.events.find((event) => event.type === "revision.submitted");
    expect(revision?.data.text).toBe("answer 0");
  });

  it("throws when an answer is empty", async () => {
    const model: ModelClient = {
      async complete() {
        return { text: "   " };
      },
    };
    await expect(runCouncil(base, model)).rejects.toMatchObject({ code: "empty_answer" });
  });

  it("skips the referee when the user picks no model, even if the answer is long", async () => {
    const long = "n".repeat(3000);
    const model: ModelClient = {
      async complete(request) {
        if (request.phase === "answer") return { text: long };
        if (request.phase === "revise") return { text: long, decisions: [] };
        if (request.phase === "score") {
          return {
            text: "",
            scores: (request.targets ?? []).map((target) => ({
              targetLabel: target.label,
              score: 7,
              issue: "note",
            })),
          };
        }
        throw new Error("referee should not be called");
      },
    };
    const result = await runCouncil({ ...base, hakemProfileId: "   " }, model);
    expect(result.summaryUsed).toBe(false);
    expect(result.events.some((event) => event.data.reason === "no_model")).toBe(true);
  });

  it("summarizes a long winner only for a user-selected referee profile", async () => {
    const long = `${"word ".repeat(600)} 2024`;
    const model: ModelClient = {
      async complete(request) {
        if (request.phase === "answer" || request.phase === "revise") {
          return { text: long, decisions: [] };
        }
        if (request.phase === "score") {
          return {
            text: "",
            scores: (request.targets ?? []).map((target, index) => ({
              targetLabel: target.label,
              score: 8 - (request.seat === 0 ? 0 : index),
              issue: "note",
            })),
          };
        }
        if (request.repair) return { text: "kept 2024" };
        return { text: "invented 1999" };
      },
    };
    const repaired = await runCouncil(
      { ...base, hakemProfileId: "claude:haiku", summarizeOverChars: 100 },
      model,
    );
    expect(repaired.summaryUsed).toBe(true);
    expect(repaired.winnerSummary).toBe("kept 2024");
    expect(repaired.callCount).toBe(2 * 3 * 2 + 2);
    expect(repaired.ordered[0]?.text).toBe(repaired.winnerText);

    const faithful: ModelClient = {
      async complete(request) {
        if (request.phase === "summarize") return { text: "short 2024" };
        return model.complete(request);
      },
    };
    const once = await runCouncil(
      { ...base, hakemProfileId: "cursor:composer", summarizeOverChars: 100 },
      faithful,
    );
    expect(once.winnerSummary).toBe("short 2024");
    expect(once.callCount).toBe(2 * 3 * 2 + 1);

    const bothFail: ModelClient = {
      async complete(request) {
        if (request.phase === "summarize") return { text: "x".repeat(5000) };
        return model.complete(request);
      },
    };
    const failed = await runCouncil(
      { ...base, hakemProfileId: "custom:model", summarizeOverChars: 100 },
      bothFail,
    );
    expect(failed.summaryUsed).toBe(false);
    expect(failed.winnerSummary).toBeNull();
    expect(failed.winnerText.length).toBeGreaterThan(100);
    expect(failed.events.some((event) => event.type === "referee.summary.failed")).toBe(true);
  });

  it("leaves a short winner unsummarized when a profile is selected", async () => {
    const result = await runCouncil(
      { ...base, hakemProfileId: "claude:haiku", summarizeOverChars: 5000 },
      createMockModel(1),
    );
    expect(result.events.some((event) => event.data.reason === "under_threshold")).toBe(true);
    expect(result.summaryUsed).toBe(false);
  });
});

describe("golden ndjson", () => {
  it("matches the committed fake-model recording", async () => {
    const result = await runCouncil(base, createMockModel(1));
    const ndjson = exportNdjson(result.events);
    if (process.env.UPDATE_GOLDEN === "1") {
      mkdirSync(path.dirname(goldenPath), { recursive: true });
      writeFileSync(goldenPath, ndjson);
    }
    const committed = readFileSync(goldenPath, "utf8");
    expect(ndjson).toBe(committed);
    expect(ndjson).not.toContain(process.env.HOME ?? "/Users");
  });
});
