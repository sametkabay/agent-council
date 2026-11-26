export interface DemoRecording {
  kind: "agent-council/demo-session";
  v: 1;
  generatedWith: string;
  note: string;
  events: unknown[];
}

export function parseDemoRecording(raw: unknown): DemoRecording {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("demo recording must be an object");
  }
  const record = raw as Record<string, unknown>;
  if (record.kind !== "agent-council/demo-session" || record.v !== 1) {
    throw new Error("unsupported demo recording");
  }
  if (typeof record.generatedWith !== "string" || typeof record.note !== "string") {
    throw new Error("demo recording is missing a note");
  }
  if (!Array.isArray(record.events)) throw new Error("demo recording has no events");
  return {
    kind: "agent-council/demo-session",
    v: 1,
    generatedWith: record.generatedWith,
    note: record.note,
    events: record.events,
  };
}
