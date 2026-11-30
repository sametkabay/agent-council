import { describe, expect, it } from "vitest";
import { runCouncil, type RunOptions } from "./engine.ts";
import { createMockModel } from "./mockModel.ts";
import { exportNdjson } from "./redact.ts";
import type { CouncilEvent, LiveEvent, ModelCallHooks, ModelClient, ModelRequest } from "./types.ts";

const config = { question: "Why is the sky blue?", agentCount: 2, rounds: 2, seed: 3, hakemProfileId: null } as const;

function det(): RunOptions {
  let wall = 0;
  let mono = 0;
  return { sid: "01JD0000000000000000000STR", now: () => 1_700_000_000_000 + (wall += 5), monotonic: () => (mono += 3) };
}

const ofType = (events: readonly CouncilEvent[], type: string) => events.filter((event) => event.type === type);

describe("streaming through the engine", () => {
  it("logs call.delta as trace events, with the final text and the thought on call.completed", async () => {
    const model = createMockModel(3, { chunkChars: 7, reasoning: "First think. Then answer." });
    const result = await runCouncil(config, model, { ...det(), deltaIntervalMs: 0 });
    const answers = result.events.filter((event) => event.call === "answer.1.0");
    const deltas = answers.filter((event) => event.type === "call.delta");
    expect(deltas.length).toBeGreaterThan(3);
    for (const delta of deltas) {
      expect(delta.cls).toBe("trace");
      expect(delta.lvl).toBe("debug");
      expect(delta.att).toBe(1);
    }
    const streamed = deltas.map((event) => String(event.data.text ?? "")).join("");
    const thought = deltas.map((event) => String(event.data.reasoning ?? "")).join("");
    const completed = answers.find((event) => event.type === "call.completed")!;
    const submitted = answers.find((event) => event.type === "answer.submitted")!;
    expect(streamed).toBe(submitted.data.text);
    expect(thought).toBe("First think. Then answer.");
    expect(completed.data.reasoning).toBe("First think. Then answer.");
    expect(typeof completed.data.ttftMs).toBe("number");
    // latencyMs is still the whole call, never the time to the first token.
    expect(completed.data.latencyMs as number).toBeGreaterThanOrEqual(completed.data.ttftMs as number);
    // Order: started, deltas, completed.
    const kinds = answers.map((event) => event.type);
    expect(kinds.indexOf("call.started")).toBeLessThan(kinds.indexOf("call.delta"));
    expect(kinds.lastIndexOf("call.delta")).toBeLessThan(kinds.indexOf("call.completed"));
  });

  it("tells onProgress about each piece the moment it arrives, ahead of the log", async () => {
    const live: LiveEvent[] = [];
    const logged: CouncilEvent[] = [];
    const model = createMockModel(3, { chunkChars: 10 });
    await runCouncil(config, model, {
      ...det(),
      deltaIntervalMs: 0,
      onProgress: (event) => live.push(event),
      onEvent: (event) => logged.push(event),
    });
    const liveDeltas = live.filter((event) => event.type === "call.delta" && event.call === "answer.1.1");
    const loggedDeltas = logged.filter((event) => event.type === "call.delta" && event.call === "answer.1.1");
    expect(liveDeltas.length).toBeGreaterThan(1);
    expect(liveDeltas.map((event) => event.data)).toEqual(loggedDeltas.map((event) => event.data));
  });

  it("joins the pieces of one interval into one event, and flushes the rest at the end", async () => {
    const model: ModelClient = {
      async complete(request, hooks) {
        for (const text of ["a", "b", "c", "d"]) hooks?.onDelta?.({ text });
        return { text: request.phase === "answer" ? "abcd" : "[]" };
      },
    };
    // The injected clock moves 3 ms per read: a 10 ms interval joins about three pieces.
    const result = await runCouncil({ ...config, agentCount: 2, rounds: 2 }, model, { ...det(), deltaIntervalMs: 10, maxRetries: 0 }).catch((error) => error);
    const events: CouncilEvent[] = result.events;
    const deltas = events.filter((event) => event.type === "call.delta" && event.call === "answer.1.0");
    expect(deltas.length).toBeGreaterThan(0);
    expect(deltas.length).toBeLessThan(4);
    expect(deltas.map((event) => event.data.text).join("")).toBe("abcd");
  });

  it("flushes a held piece on a timer when the model pauses", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const seen: string[] = [];
    const model: ModelClient = {
      async complete(request, hooks) {
        hooks?.onDelta?.({ text: "first " });
        hooks?.onDelta?.({ text: "second" });
        await gate;
        return { text: request.phase === "answer" ? "first second" : "[]" };
      },
    };
    const run = runCouncil({ ...config, agentCount: 2, rounds: 2 }, model, {
      ...det(),
      deltaIntervalMs: 20,
      onProgress: (event) => {
        if (event.type === "call.delta" && event.call === "answer.1.0") seen.push(String(event.data.text));
      },
    }).catch(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 120));
    // Both pieces were shown while the call was still open.
    expect(seen.join("")).toBe("first second");
    release();
    await run;
  });

  it("keeps the log byte-for-byte as before when the model does not stream", async () => {
    const plain = await runCouncil(config, createMockModel(3), det());
    expect(ofType(plain.events, "call.delta")).toHaveLength(0);
    for (const event of ofType(plain.events, "call.completed")) {
      expect(Object.keys(event.data).sort()).toEqual(["chars", "latencyMs"]);
    }
  });

  it("a streaming model gives the same ranking and texts as its quiet twin", async () => {
    const quiet = await runCouncil(config, createMockModel(3), det());
    const loud = await runCouncil(config, createMockModel(3, { chunkChars: 5, reasoning: "hm" }), { ...det(), deltaIntervalMs: 0 });
    expect(loud.winnerText).toBe(quiet.winnerText);
    expect(loud.ranking).toEqual(quiet.ranking);
    expect(loud.events.filter((event) => event.cls === "core").map((event) => event.type)).toEqual(
      quiet.events.map((event) => event.type),
    );
  });

  it("passes the abort signal to the model and records what was streamed before a failure", async () => {
    const controller = new AbortController();
    let received: AbortSignal | undefined;
    const model: ModelClient = {
      async complete(_request: ModelRequest, hooks?: ModelCallHooks) {
        received = hooks?.signal;
        hooks?.onDelta?.({ text: "partial " });
        throw new Error("Cancelled");
      },
    };
    const error = await runCouncil(config, model, { ...det(), signal: controller.signal, deltaIntervalMs: 0 }).catch((caught) => caught);
    expect(received).toBe(controller.signal);
    const events = error.events as CouncilEvent[];
    const failed = events.find((event) => event.type === "call.failed")!;
    const delta = events.find((event) => event.type === "call.delta")!;
    expect(delta.data.text).toBe("partial ");
    expect(events.indexOf(delta)).toBeLessThan(events.indexOf(failed));
    expect(failed.data.message).toBe("Cancelled");
  });

  it("ignores empty pieces, and falls back to the streamed thought when the reply has none", async () => {
    const model: ModelClient = {
      async complete(request, hooks) {
        hooks?.onDelta?.({});
        hooks?.onDelta?.({ text: "" });
        hooks?.onDelta?.({ reasoning: "  weighed it  " });
        return { text: request.phase === "answer" ? "ok" : "[]" };
      },
    };
    const result = await runCouncil(config, model, { ...det(), deltaIntervalMs: 0 }).catch((error) => error);
    const completed = (result.events as CouncilEvent[]).find((event) => event.type === "call.completed")!;
    expect(completed.data.reasoning).toBe("weighed it");
  });

  it("keeps trace out of an export unless asked, and the thought in the core events", async () => {
    const result = await runCouncil(config, createMockModel(3, { chunkChars: 9, reasoning: "plan" }), { ...det(), deltaIntervalMs: 0 });
    expect(exportNdjson(result.events)).not.toContain("call.delta");
    expect(exportNdjson(result.events)).toContain('"reasoning":"plan"');
    expect(exportNdjson(result.events, [], { trace: true })).toContain("call.delta");
  });
});

describe("a stop does not retry the calls it cuts short", () => {
  it("records each cut call once: no call.retry, no second attempt", async () => {
    const controller = new AbortController();
    const model: ModelClient = {
      async complete() {
        controller.abort();
        throw new Error("Cancelled");
      },
    };
    const error = await runCouncil(config, model, { ...det(), signal: controller.signal, maxRetries: 1 }).catch((caught) => caught);
    const events = error.events as CouncilEvent[];
    expect(ofType(events, "call.failed").length).toBeGreaterThan(0);
    expect(ofType(events, "call.retry")).toHaveLength(0);
    expect(events.filter((event) => event.type === "call.started" && event.att === 2)).toHaveLength(0);
    expect(error.message).toMatch(/failed: Cancelled$/);
  });
});

describe("mock model streaming", () => {
  it("stops between pieces when the signal aborts", async () => {
    const controller = new AbortController();
    const model = createMockModel(1, { chunkChars: 3, delayMs: 5 });
    const request: ModelRequest = { phase: "answer", round: 1, seat: 0, question: "q", prompt: "p" };
    const pieces: string[] = [];
    const pending = model.complete(request, {
      signal: controller.signal,
      onDelta: (delta) => {
        pieces.push(delta.text ?? "");
        controller.abort();
      },
    });
    await expect(pending).rejects.toThrow("aborted");
    expect(pieces).toHaveLength(1);
    const early = new AbortController();
    early.abort();
    await expect(createMockModel(1, { delayMs: 0 }).complete(request, { signal: early.signal, onDelta: () => undefined })).rejects.toThrow("aborted");
    await expect(createMockModel(1, { delayMs: 5 }).complete(request, { signal: early.signal, onDelta: () => undefined })).rejects.toThrow("aborted");
  });

  it("is quiet without a listener", async () => {
    const model = createMockModel(1, { reasoning: "x" });
    const reply = await model.complete({ phase: "answer", round: 1, seat: 0, question: "q", prompt: "p" });
    expect(reply.reasoning).toBeUndefined();
  });
});

describe("a call cut short keeps what it streamed", () => {
  const failedOf = (events: readonly CouncilEvent[], call: string) => events.find((event) => event.type === "call.failed" && event.call === call)!;

  it("puts the reply and the thought streamed so far on call.failed", async () => {
    const controller = new AbortController();
    const model: ModelClient = {
      async complete(_request: ModelRequest, hooks?: ModelCallHooks) {
        hooks?.onDelta?.({ reasoning: "Weigh it. " });
        hooks?.onDelta?.({ text: "Close the " });
        hooks?.onDelta?.({ text: "street" });
        controller.abort();
        throw new Error("Cancelled");
      },
    };
    const error = await runCouncil(config, model, { ...det(), signal: controller.signal, deltaIntervalMs: 0 }).catch((caught) => caught);
    const failed = failedOf(error.events as CouncilEvent[], "answer.1.0");
    expect(failed.data.partialText).toBe("Close the street");
    expect(failed.data.partialReasoning).toBe("Weigh it. ");
    expect(failed.data.message).toBe("Cancelled");
  });

  it("keeps exactly the pieces that streamed before a stop in the middle of the reply", async () => {
    const controller = new AbortController();
    let seen = 0;
    const model = createMockModel(3, { chunkChars: 6 });
    const error = await runCouncil(config, model, {
      ...det(),
      signal: controller.signal,
      deltaIntervalMs: 0,
      onProgress: (event) => {
        if (event.type !== "call.delta" || event.call !== "answer.1.1") return;
        seen += 1;
        if (seen === 3) controller.abort();
      },
    }).catch((caught) => caught);
    const events = error.events as CouncilEvent[];
    const pieces = events.filter((event) => event.type === "call.delta" && event.call === "answer.1.1");
    const failed = failedOf(events, "answer.1.1");
    expect(pieces).toHaveLength(3);
    expect(failed.data.partialText).toBe(pieces.map((event) => String(event.data.text)).join(""));
    expect(String(failed.data.partialText).length).toBeGreaterThan(0);
  });

  it("adds no partial field when the call had streamed nothing", async () => {
    const model: ModelClient = {
      async complete() {
        throw new Error("HTTP 503");
      },
    };
    const error = await runCouncil(config, model, det()).catch((caught) => caught);
    const failed = failedOf(error.events as CouncilEvent[], "answer.1.0");
    expect(failed.data).not.toHaveProperty("partialText");
    expect(failed.data).not.toHaveProperty("partialReasoning");
  });

  it("keeps the partial reply of an attempt that is retried, and the retry answers in full", async () => {
    let failedOnce = false;
    const model: ModelClient = {
      async complete(request, hooks) {
        if (request.phase === "answer" && request.seat === 0 && !failedOnce) {
          failedOnce = true;
          hooks?.onDelta?.({ text: "half an" });
          throw new Error("HTTP 500");
        }
        return { text: request.phase === "answer" ? "full answer" : "[]" };
      },
    };
    const outcome = await runCouncil(config, model, { ...det(), deltaIntervalMs: 0, maxRetries: 1 }).then(
      (result) => result.events,
      (error) => (error.events as CouncilEvent[]),
    );
    const failed = outcome.find((event) => event.type === "call.failed" && event.call === "answer.1.0")!;
    expect(failed.att).toBe(1);
    expect(failed.data.partialText).toBe("half an");
    expect(outcome.find((event) => event.type === "call.completed" && event.call === "answer.1.0")?.att).toBe(2);
  });
});
