import { describe, expect, it } from "vitest";
import { runCouncil } from "@/core/engine";
import { createMockModel } from "@/core/mockModel";
import type { CouncilEvent } from "@/core/types";
import { initialStage, reduceStage } from "@/hall/stage";
import { makeEvent } from "@/testing/sampleEvents";
import { readerFromEvents, withLive } from "./readerView";

async function log(): Promise<CouncilEvent[]> {
  const result = await runCouncil({ question: "Pick one.", agentCount: 3, rounds: 2, seed: 4, hakemProfileId: null }, createMockModel(4));
  return result.events;
}

describe("the reader's data for a seat, from the core events", () => {
  it("has the latest text, the first answer as the draft, and what the seat did with each note", async () => {
    const events = await log();
    for (const seat of [0, 1, 2]) {
      const data = readerFromEvents(events, seat);
      const answer = events.find((event) => event.type === "answer.submitted" && event.seat === seat)!;
      const revision = events.find((event) => event.type === "revision.submitted" && event.seat === seat)!;
      expect(data.draft).toBe(answer.data.text);
      expect(data.revised).toBe(revision.data.text);
      expect(data.text).toBe(revision.data.text);
      // Two other seats critiqued it in each of the two rounds. The seat answered the first pair in its
      // revision; the last pair came after the last revision, so they have no verdict yet.
      expect(data.notes).toHaveLength(4);
      expect(data.notes.map((note) => note.round)).toEqual([1, 1, 2, 2]);
      expect(data.notes.slice(0, 2).map((note) => note.fromSeat).sort()).toEqual([0, 1, 2].filter((other) => other !== seat));
      for (const note of data.notes) expect(note.text).not.toBe("");
      for (const note of data.notes.slice(0, 2)) expect(note.verdict).not.toBeNull();
      for (const note of data.notes.slice(2)) expect(note.verdict).toBeNull();
      expect(data.score).not.toBeNull();
    }
  });

  it("keeps the notes back until their round is scored: the authors stay hidden until then", async () => {
    const events = await log();
    const at = events.findIndex((event) => event.type === "scores.computed");
    const before = readerFromEvents(events.slice(0, at), 0);
    expect(before.notes).toEqual([]);
    expect(before.score).toBeNull();
    expect(readerFromEvents(events.slice(0, at + 1), 0).notes.length).toBeGreaterThan(0);
  });

  it("has no draft before a revision, and takes the thought and the time of the seat's own call", () => {
    const base = { phase: "answer", round: 1, seat: 1, call: "answer.1.1", att: 1 } as const;
    const events = [
      makeEvent(1, "call.completed", { ...base, data: { chars: 3, latencyMs: 1250, reasoning: "Hmm" } }),
      makeEvent(2, "answer.submitted", { ...base, data: { text: "First" } }),
      makeEvent(3, "call.completed", { ...base, seat: 0, call: "answer.1.0", data: { chars: 3, latencyMs: 5, reasoning: "Not mine" } }),
    ];
    const data = readerFromEvents(events, 1);
    expect(data).toMatchObject({ text: "First", draft: null, revised: null, thought: "Hmm", ms: 1250, notes: [] });
    expect(readerFromEvents([], 1)).toMatchObject({ text: "", thought: "", ms: null, score: null });
  });

  it("a call with no measured time has no time: never 0 ms", () => {
    const base = { phase: "answer", round: 1, seat: 0, call: "answer.1.0", att: 1 } as const;
    const data = readerFromEvents([makeEvent(1, "call.completed", { ...base, data: { chars: 3, latencyMs: 0 } })], 0);
    expect(data.ms).toBeNull();
  });
});

describe("the live state laid over the events' view", () => {
  it("shows the text as it streams and the thought of the call in flight", () => {
    let state = initialStage(2);
    const base = { phase: "answer", round: 1, seat: 0, call: "answer.1.0", att: 1 } as const;
    state = reduceStage(state, makeEvent(1, "session.created", { data: { config: { agentCount: 2, rounds: 2 } } }));
    state = reduceStage(state, makeEvent(2, "phase.started", { phase: "answer", round: 1, data: {} }));
    state = reduceStage(state, makeEvent(2, "call.started", { ...base, data: { prompt: "p" } }));
    state = reduceStage(state, makeEvent(3, "call.delta", { ...base, cls: "trace", data: { reasoning: "Thinking hard" } }));
    const seat = state.seats[0]!;
    const idle = readerFromEvents([], 0);
    const live = withLive(idle, seat);
    expect(live.data.thought).toContain("Thinking hard");
    expect(live.thoughtFlowing).toBe(true);
    expect(live.flowing).toBe(false);

    state = reduceStage(state, makeEvent(4, "call.delta", { ...base, cls: "trace", data: { text: "Close the street" } }));
    const writing = withLive(idle, state.seats[0]!);
    expect(writing.data.text).toContain("Close the street");
    expect(writing.flowing).toBe(true);
  });
});
