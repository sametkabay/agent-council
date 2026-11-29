import { afterEach, describe, expect, it, vi } from "vitest";
import { demoConfig } from "@/hall/demo";
import { makeEvent, sampleEvents } from "@/testing/sampleEvents";
import { runCouncil } from "./engine.ts";
import { createMockModel } from "./mockModel.ts";
import { exportNdjson, exportSessionJson, SESSION_KIND } from "./redact.ts";
import { replaySession } from "./replay.ts";
import { importSession, MAX_IMPORT_CHARS, MAX_IMPORT_EVENTS, validateEvents } from "./session.ts";
import type { CouncilEvent } from "./types.ts";

const events = sampleEvents();
const meta = { sid: events[0]?.sid ?? "", question: "q", status: "completed" as const };

function bad(text: string): string {
  const result = importSession(text);
  if (result.ok) throw new Error("expected the import to fail");
  return result.issues.join("; ");
}

function mutate(index: number, change: (event: Record<string, unknown>) => void): string {
  const copy = structuredClone(events) as unknown as Array<Record<string, unknown>>;
  change(copy[index] as Record<string, unknown>);
  return JSON.stringify({ kind: SESSION_KIND, v: 1, events: copy });
}

describe("session export and import", () => {
  it("round-trips agent-council/session@1 JSON", () => {
    const config = demoConfig(3, 2, "en");
    const file = exportSessionJson({ ...meta, config, events }, [], { exportedAt: 1_700_000_999_000 });
    const doc = JSON.parse(file) as Record<string, unknown>;
    expect(doc).toMatchObject({ kind: "agent-council/session", v: 1, sid: meta.sid, exportedAt: 1_700_000_999_000 });
    const result = importSession(file);
    if (!result.ok) throw new Error(result.issues.join("; "));
    expect(result.session.format).toBe("json");
    expect(result.session.events).toEqual(events);
    expect(result.session.config).toEqual(config);
    expect(result.session.status).toBe("completed");
    expect(replaySession(result.session.events)).toEqual(replaySession(events));
  });

  it("leaves exportedAt and config out when not given, so exports repeat byte for byte", () => {
    const file = exportSessionJson({ ...meta, events });
    const doc = JSON.parse(file) as Record<string, unknown>;
    expect("exportedAt" in doc).toBe(false);
    expect("config" in doc).toBe(false);
    expect(exportSessionJson({ ...meta, events })).toBe(file);
    const result = importSession(file);
    expect(result.ok && result.session.config).toBe(null);
  });

  it("round-trips NDJSON", () => {
    const result = importSession(exportNdjson(events));
    if (!result.ok) throw new Error(result.issues.join("; "));
    expect(result.session.format).toBe("ndjson");
    expect(result.session.events).toEqual(events);
    expect(result.session.question).toBe(replaySession(events).question);
  });

  it("reads a single-line NDJSON file and a demo-session recording", () => {
    const first = events[0] as CouncilEvent;
    const single = importSession(JSON.stringify(first));
    expect(single.ok && single.session.events).toHaveLength(1);
    expect(single.ok && single.session.status).toBe("running");

    const demo = importSession(
      JSON.stringify({ kind: "agent-council/demo-session", v: 1, generatedWith: "x", note: "n", events }),
    );
    expect(demo.ok && demo.session.format).toBe("demo");
    expect(demo.ok && demo.session.events.length).toBe(events.length);
  });

  it("drops trace events from an export unless asked, and keeps them when asked", () => {
    const trace = makeEvent(events.length + 1, "call.raw", { sid: meta.sid, call: "answer.1.0", att: 1, data: { text: "raw" } });
    const log = [...events, trace];
    expect(importSession(exportSessionJson({ ...meta, events: log }))).toMatchObject({
      ok: true,
      session: { events: { length: events.length } },
    });
    const full = importSession(exportSessionJson({ ...meta, events: log }, [], { trace: true }));
    expect(full.ok && full.session.events.at(-1)?.type).toBe("call.raw");
  });

  it("imports a log that was cut off, as a replay with an open end", () => {
    const result = importSession(exportNdjson(events.slice(0, 20)));
    expect(result.ok && result.session.status).toBe("running");
  });

  it("ignores a config in the file that does not validate", () => {
    const doc = JSON.parse(exportSessionJson({ ...meta, events })) as Record<string, unknown>;
    doc.config = { version: 99 };
    const result = importSession(JSON.stringify(doc));
    expect(result.ok && result.session.config).toBeNull();
  });
});

describe("import validation", () => {
  it("refuses empty, huge and non-JSON input", () => {
    expect(bad("")).toMatch(/empty/);
    expect(bad("   \n ")).toMatch(/empty/);
    expect(bad("x".repeat(MAX_IMPORT_CHARS + 1))).toMatch(/too large/);
    expect(bad("not json\n{}")).toMatch(/line 1 is not JSON/);
    expect(bad('{"v":1}\n{broken')).toMatch(/line 2/);
    expect(bad("[]")).toMatch(/event 1/);
  });

  it("refuses unknown file kinds and malformed documents", () => {
    expect(bad('{"kind":"something/else"}')).toMatch(/unsupported file kind/);
    expect(bad(`{"kind":"${SESSION_KIND}","v":2,"events":[]}`)).toMatch(/v/);
    expect(bad(`{"kind":"${SESSION_KIND}","v":1}`)).toMatch(/events/);
    expect(bad(`{"kind":"${SESSION_KIND}","v":1,"events":[]}`)).toMatch(/no events/);
    expect(bad('{"kind":"agent-council/demo-session","v":2,"events":[]}')).toMatch(/v/);
  });

  it("names the event that broke the envelope", () => {
    expect(bad(mutate(2, (event) => (event.v = 2)))).toMatch(/event 3: v/);
    expect(bad(mutate(0, (event) => (event.type = "evil.type")))).toMatch(/event 1: type/);
    expect(bad(mutate(0, (event) => (event.seq = 0)))).toMatch(/event 1: seq/);
    expect(bad(mutate(0, (event) => (event.lvl = "fatal")))).toMatch(/lvl/);
    expect(bad(mutate(0, (event) => (event.seat = -1)))).toMatch(/seat/);
    expect(bad(mutate(0, (event) => (event.data = "text")))).toMatch(/data/);
    expect(bad(mutate(0, (event) => delete event.sid))).toMatch(/sid/);
  });

  it("rejects seq that does not rise and a sid that changes", () => {
    expect(bad(mutate(3, (event) => (event.seq = 1)))).toMatch(/event 4: seq must rise/);
    expect(bad(mutate(3, (event) => (event.sid = "01OTHER")))).toMatch(/sid changes/);
  });

  it("checks the data the reducer reads, per event type", () => {
    const at = (type: string) => events.findIndex((event) => event.type === type);
    expect(bad(mutate(at("session.created"), (e) => ((e.data as Record<string, unknown>).seed = "1")))).toMatch(/session\.created/);
    expect(bad(mutate(at("session.created"), (e) => ((e.data as { config: { agentCount: number } }).config.agentCount = 99)))).toMatch(/agentCount/);
    expect(bad(mutate(at("answer.submitted"), (e) => ((e.data as Record<string, unknown>).text = 5)))).toMatch(/answer\.submitted/);
    expect(bad(mutate(at("revision.submitted"), (e) => ((e.data as Record<string, unknown>).decisions = [{ verdict: "maybe" }])))).toMatch(/revision\.submitted/);
    expect(bad(mutate(at("critique.submitted"), (e) => ((e.data as Record<string, unknown>).votes = "none")))).toMatch(/critique\.submitted/);
    expect(bad(mutate(at("scores.computed"), (e) => ((e.data as Record<string, unknown>).table = [1])))).toMatch(/scores\.computed/);
    expect(bad(mutate(at("ranking.final"), (e) => delete (e.data as Record<string, unknown>).winnerSeat))).toMatch(/ranking\.final/);
    expect(bad(mutate(at("referee.summary.completed"), (e) => ((e.data as Record<string, unknown>).text = null)))).toMatch(/referee\.summary\.completed/);
    expect(bad(mutate(events.findIndex((e) => e.type === "phase.started" && e.phase === "critique"), (e) => ((e.data as Record<string, unknown>).labels = "AB")))).toMatch(/phase\.started/);
  });

  it("checks session.failed and referee data shapes", () => {
    const failedLog = [
      makeEvent(1, "session.failed", { data: { code: 1, message: "x" } }),
    ];
    expect(validateEvents(failedLog)).toMatchObject({ ok: false });
    const skipped = [makeEvent(1, "referee.summary.skipped", { data: {} })];
    expect(validateEvents(skipped)).toMatchObject({ ok: false });
    const failedRef = [makeEvent(1, "referee.summary.failed", { data: { reason: 3 } })];
    expect(validateEvents(failedRef)).toMatchObject({ ok: false });
  });

  it("requires a session.created event", () => {
    const orphan = JSON.stringify(makeEvent(1, "session.started"));
    expect(bad(orphan)).toMatch(/session\.created/);
  });

  it("caps the number of events", () => {
    const many = Array.from({ length: MAX_IMPORT_EVENTS + 1 }, (_, index) => makeEvent(index + 1, "log"));
    expect(validateEvents(many)).toEqual({ ok: false, issues: [expect.stringMatching(/too many events/)] });
  });
});

describe("export leak test", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  const leaks = [
    "sk-abcdEFGH12345678",
    "sk-ant-api03-AbCdEf_1234567890",
    "AIzaSyA1234567890abcdefghijk",
    "ghp_1234567890abcdefghijkl",
    "Bearer abcDEF123.456-xyz",
    "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dBjftJeZ4CVPmB92K27uhbUJU1p1r",
    "/Users/leaktest/project",
  ];
  const vaultKey = "byok-key-held-in-the-vault";

  async function leakyRun() {
    vi.stubEnv("HOME", "/Users/leaktest");
    const mock = createMockModel(3);
    const question = `Why does ${leaks.join(" and ")} appear? Use ${vaultKey}.`;
    const result = await runCouncil(
      { question, agentCount: 3, rounds: 2, seed: 3, hakemProfileId: "demo-referee", summarizeOverChars: 10 },
      {
        async complete(request) {
          const reply = await mock.complete(request);
          return request.phase === "answer" ? { text: `${reply.text} ${leaks.join(" ")} ${vaultKey}` } : reply;
        },
      },
      {},
    );
    return { question, events: result.events, sid: result.sid };
  }

  it("scrubs the whole JSON document: events, question and config, with trace on or off", async () => {
    const { question, events: raw, sid } = await leakyRun();
    const trace = makeEvent(raw.length + 1, "call.raw", {
      sid,
      call: "answer.1.0",
      att: 1,
      data: { text: `echo ${leaks.join(" ")} ${vaultKey}` },
    });
    const config = { ...demoConfig(3, 2, "en"), note: vaultKey };
    const doc = { sid, question, status: "completed" as const, config, events: [...raw, trace] };
    for (const secret of [...leaks, vaultKey]) expect(JSON.stringify(doc)).toContain(secret);

    for (const options of [{}, { trace: true }]) {
      const file = exportSessionJson(doc, [vaultKey], options);
      for (const secret of [...leaks, vaultKey]) expect(file).not.toContain(secret);
      expect(file).not.toContain("/Users/leaktest");
      expect(file).not.toMatch(/sk-ant-|AIza|ghp_|eyJ/);
      expect(file).toContain("[REDACTED]");
      expect(file).toContain("~/project");
    }
  });

  it("scrubs a hostile import again before anything keeps it", async () => {
    const { events: raw } = await leakyRun();
    const file = JSON.stringify({ kind: SESSION_KIND, v: 1, events: raw });
    const result = importSession(file, [vaultKey]);
    if (!result.ok) throw new Error(result.issues.join("; "));
    const kept = JSON.stringify(result.session.events);
    for (const secret of [...leaks, vaultKey]) expect(kept).not.toContain(secret);
    expect(kept).toContain("[REDACTED]");
  });

  it("scrubs and gates an imported config too", async () => {
    const { events: raw } = await leakyRun();
    const base = demoConfig(3, 2, "en");
    const profiles = base.profiles.map((profile, index) => (index === 0 ? { ...profile, persona: `Use ${vaultKey}` } : profile));
    const result = importSession(JSON.stringify({ kind: SESSION_KIND, v: 1, config: { ...base, profiles }, events: raw }), [vaultKey]);
    if (!result.ok) throw new Error(result.issues.join("; "));
    expect(JSON.stringify(result.session.config)).not.toContain(vaultKey);

    const patterned = base.profiles.map((profile, index) => (index === 0 ? { ...profile, persona: leaks[0] } : profile));
    const gated = importSession(JSON.stringify({ kind: SESSION_KIND, v: 1, config: { ...base, profiles: patterned }, events: raw }), []);
    if (!gated.ok) throw new Error(gated.issues.join("; "));
    expect(JSON.stringify(gated.session)).not.toContain(leaks[0]);
  });
});

describe("import of a call cut short", () => {
  // Appended after the sample's own events, so the seq keeps rising.
  const failedEvent = (data: Record<string, unknown>, seq: number) => ({ ...events[0], seq, type: "call.failed", cls: "core", lvl: "error", data });
  const nextSeq = (base: CouncilEvent[]) => (base.at(-1)?.seq ?? 0) + 1;

  it("accepts the partial reply of a stopped call and keeps it", () => {
    const base = events.filter((event) => event.type !== "call.failed");
    const file = JSON.stringify({
      kind: SESSION_KIND,
      v: 1,
      events: [...base, failedEvent({ class: "error", message: "Cancelled", latencyMs: 9, partialText: "Close the", partialReasoning: "hm" }, nextSeq(base))],
    });
    const result = importSession(file);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const kept = result.session.events.find((event) => event.type === "call.failed")!;
    expect(kept.data.partialText).toBe("Close the");
    expect(kept.data.partialReasoning).toBe("hm");
  });

  it("reads an older call.failed that has no partial reply as before", () => {
    const base = events.filter((event) => event.type !== "call.failed");
    const old = failedEvent({ class: "error", message: "HTTP 503", latencyMs: 9 }, nextSeq(base));
    const result = importSession(JSON.stringify({ kind: SESSION_KIND, v: 1, events: [...base, old] }));
    expect(result.ok).toBe(true);
  });

  it("refuses a partial reply that is not text", () => {
    const base = events.filter((event) => event.type !== "call.failed");
    const broken = failedEvent({ class: "error", message: "x", partialText: 42 }, nextSeq(base));
    expect(bad(JSON.stringify({ kind: SESSION_KIND, v: 1, events: [...base, broken] }))).toMatch(/call\.failed\): data\.partialText/);
  });
});
