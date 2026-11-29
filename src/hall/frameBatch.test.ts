import { describe, expect, it } from "vitest";
import type { LiveEvent } from "@/core/types";
import { createFrameBatch } from "./frameBatch.ts";

function event(type: LiveEvent["type"], text = ""): LiveEvent {
  return {
    v: 1,
    sid: "s",
    ts: 0,
    type,
    level: "debug",
    phase: "answer",
    round: 1,
    seat: 0,
    call: "answer.1.0",
    att: 1,
    data: text === "" ? {} : { text },
  } as unknown as LiveEvent;
}

function harness() {
  const frames: Array<() => void> = [];
  const delivered: string[] = [];
  let batches = 0;
  const batch = createFrameBatch(
    (item) => delivered.push(`${item.type}:${String(item.data.text ?? "")}`),
    (run) => {
      const scheduled = () => {
        batches += 1;
        run();
      };
      frames.push(scheduled);
      return () => {
        const at = frames.indexOf(scheduled);
        if (at >= 0) frames.splice(at, 1);
      };
    },
  );
  return { batch, frames, delivered, batches: () => batches };
}

describe("createFrameBatch", () => {
  it("holds streamed pieces until the frame and delivers them together, in order", () => {
    const { batch, frames, delivered, batches } = harness();
    for (const text of ["a", "b", "c", "d"]) batch.push(event("call.delta", text));
    expect(delivered).toEqual([]);
    expect(frames).toHaveLength(1);
    frames.shift()?.();
    expect(batches()).toBe(1);
    expect(delivered).toEqual(["call.delta:a", "call.delta:b", "call.delta:c", "call.delta:d"]);
  });

  it("delivers the waiting pieces before any other event, at once", () => {
    const { batch, frames, delivered } = harness();
    batch.push(event("call.delta", "x"));
    batch.push(event("call.delta", "y"));
    batch.push(event("call.completed"));
    expect(delivered).toEqual(["call.delta:x", "call.delta:y", "call.completed:"]);
    expect(frames).toHaveLength(0);
  });

  it("passes other events straight through", () => {
    const { batch, frames, delivered } = harness();
    batch.push(event("call.started"));
    expect(delivered).toEqual(["call.started:"]);
    expect(frames).toHaveLength(0);
  });

  it("flushes on demand and drops everything on dispose", () => {
    const { batch, frames, delivered } = harness();
    batch.push(event("call.delta", "1"));
    batch.flush();
    expect(delivered).toEqual(["call.delta:1"]);
    batch.push(event("call.delta", "2"));
    batch.dispose();
    expect(frames).toHaveLength(0);
    batch.flush();
    expect(delivered).toEqual(["call.delta:1"]);
  });
});
