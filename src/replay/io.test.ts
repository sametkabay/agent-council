import { describe, expect, it } from "vitest";
import { MAX_IMPORT_CHARS } from "@/core/session";
import { makeEvent, sampleEvents } from "@/testing/sampleEvents";
import { buildExport, exportFileName, metaFromEvents, readImportFile, type FileLike } from "./io";

const file = (name: string, text: string, size = text.length): FileLike => ({ name, size, text: async () => text });

describe("export and import", () => {
  const events = sampleEvents();
  const meta = metaFromEvents(events)!;

  it("reads the session facts from the log", () => {
    expect(meta).toMatchObject({ sid: "01JD0000000000000000SAMPLE", status: "completed" });
    expect(meta.question).toContain("four-day work week");
    expect(metaFromEvents([])).toBeNull();
    expect(metaFromEvents(events.slice(0, 5))?.status).toBe("running");
    expect(exportFileName(meta.sid)).toBe("agent-council-01jd0000.json");
  });

  it("an exported file imports back to an identical replay", async () => {
    const text = buildExport(meta, events, [], false);
    const imported = await readImportFile(file("run.json", text), []);
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;
    expect(imported.events).toEqual(events);
    expect(imported.question).toBe(meta.question);
    expect(imported.name).toBe("run.json");
  });

  it("export leaves out trace unless asked, and scrubs keys and the secrets it is given", async () => {
    const leaky = [
      ...events.slice(0, 4),
      makeEvent(900, "call.raw", { call: "answer.1.0", att: 1, data: { text: "trace line" } }),
      makeEvent(901, "log", { data: { msg: "token sk-ant-api03-abcdefghijklmnop and my-own-secret-value" } }),
    ];
    const plain = buildExport(meta, leaky, ["my-own-secret-value"], false);
    expect(plain).not.toContain("trace line");
    expect(plain).not.toContain("sk-ant-api03");
    expect(plain).not.toContain("my-own-secret-value");
    expect(plain).toContain("[REDACTED]");
    expect(buildExport(meta, leaky, [], true)).toContain("trace line");
  });

  it("imports NDJSON too, and scrubs an imported file again", async () => {
    const lines = events.slice(0, 6).map((event) => JSON.stringify({ ...event, data: { ...event.data, note: "key sk-ant-api03-zzzzzzzzzzzzzzzz" } }));
    const imported = await readImportFile(file("run.ndjson", lines.join("\n")), []);
    expect(imported.ok).toBe(true);
    if (imported.ok) expect(JSON.stringify(imported.events)).not.toContain("sk-ant-api03");
  });

  it("says what is wrong with a bad file and never asks for a key", async () => {
    const wrongKind = await readImportFile(file("x.json", JSON.stringify({ kind: "something/else", v: 1, events: [] })), []);
    expect(wrongKind).toMatchObject({ ok: false, unreadable: false });
    const broken = await readImportFile(file("x.json", "{not json"), []);
    expect(broken).toMatchObject({ ok: false });
    const risingSeq = JSON.stringify({ kind: "agent-council/session", v: 1, events: [events[0], { ...events[1], seq: 1 }] });
    const bad = await readImportFile(file("x.json", risingSeq), []);
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.issue).toMatch(/seq/);
    const huge = await readImportFile({ name: "big.json", size: MAX_IMPORT_CHARS + 1, text: async () => Promise.reject(new Error("read")) }, []);
    expect(huge).toEqual({ ok: false, issue: "the file is too large", unreadable: false });
    const unreadable = await readImportFile({ name: "x", size: 1, text: async () => Promise.reject(new Error("boom")) }, []);
    expect(unreadable).toMatchObject({ ok: false, unreadable: true });
  });
});
