import sample from "./mock-session.json";
import { loadDemoRecording } from "@/replay/demoPlayer";
import type { CouncilEvent, EventType } from "@/core/types";

/** The deterministic mock session (`mock-session.json`), validated. Test helper. */
export function sampleEvents(): CouncilEvent[] {
  return loadDemoRecording(sample).events;
}

/** A hand-made event, for tests that need trace events the engine does not emit yet. */
export function makeEvent(seq: number, type: EventType, over: Partial<CouncilEvent> = {}): CouncilEvent {
  return {
    v: 1,
    sid: "01TEST",
    seq,
    ts: 1_700_000_000_000 + seq,
    t: seq * 10,
    type,
    cls: type === "call.delta" || type === "call.raw" || type === "call.stderr" ? "trace" : "core",
    lvl: "info",
    round: null,
    phase: null,
    seat: null,
    call: null,
    att: null,
    parent: null,
    data: {},
    ...over,
  };
}
