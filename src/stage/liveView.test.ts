import { describe, expect, it } from "vitest";
import { LOCALES } from "@/i18n";
import { initialStage, type SeatState, type StageState } from "@/hall/stage";
import { THINK_LONG_MS } from "@/ui/motion";
import { agentName, modelLabels, SEAT_AGENT_NAMES } from "./agentNames";
import { cardKind, cardLines, finishedSeats, formatMeasured, hasTokens, seatStatusKey, stageStopped, tablePhase } from "./liveView";
import { stageModeForWidth } from "./stageMode";

const seat = (patch: Partial<SeatState> = {}): SeatState => ({ ...initialStage(2).seats[0]!, ...patch });
const stage = (patch: Partial<StageState> = {}, seats?: Partial<SeatState>[]): StageState => {
  const base = initialStage(3);
  return { ...base, ...patch, seats: base.seats.map((s, i) => ({ ...s, ...(seats?.[i] ?? {}) })) };
};

describe("seatStatusKey", () => {
  it("maps the seat's status to the vocabulary", () => {
    expect(seatStatusKey(seat())).toBe("waiting");
    expect(seatStatusKey(seat({ status: "reading" }))).toBe("reading");
    expect(seatStatusKey(seat({ status: "done" }))).toBe("done");
    expect(seatStatusKey(seat({ status: "failed" }))).toBe("failed");
    expect(seatStatusKey(seat({ failed: true, status: "writing" }))).toBe("failed");
  });

  it("is thinking until answer text streams, writing after; reasoning alone is still thinking", () => {
    expect(seatStatusKey(seat({ status: "writing" }))).toBe("thinking");
    expect(seatStatusKey(seat({ status: "writing", thought: "hmm", typed: 0 }))).toBe("thinking");
    expect(seatStatusKey(seat({ status: "writing", stream: { phase: "answer", raw: "Hi" } }))).toBe("writing");
  });

  it("is 'still thinking' after THINK_LONG_MS with no token at all, and never once something streams", () => {
    const quiet = seat({ status: "writing" });
    expect(seatStatusKey(quiet, THINK_LONG_MS - 1)).toBe("thinking");
    expect(seatStatusKey(quiet, THINK_LONG_MS)).toBe("thinkingLong");
    expect(hasTokens(quiet)).toBe(false);
    expect(seatStatusKey({ ...quiet, thought: "x" }, THINK_LONG_MS * 3)).toBe("thinking");
  });
});

describe("formatMeasured", () => {
  it("is one decimal in seconds from a second on, in the language's own separator", () => {
    expect(formatMeasured(7040, "en")).toBe("7.0 s");
    expect(formatMeasured(7040, "tr")).toBe("7,0 sn");
    expect(formatMeasured(7040, "de")).toBe("7,0 s");
    expect(formatMeasured(7040, "ru")).toBe("7,0 с");
    expect(formatMeasured(7040, "ja")).toBe("7.0 秒");
    expect(formatMeasured(7040, "ko")).toBe("7.0 초");
    expect(formatMeasured(7040, "zh")).toBe("7.0 秒");
    expect(formatMeasured(72_300, "en")).toBe("72.3 s");
  });

  it("is whole milliseconds under a second, never 0.0 s (AGE-202)", () => {
    expect(formatMeasured(6, "en")).toBe("6 ms");
    expect(formatMeasured(42.4, "en")).toBe("42 ms");
    expect(formatMeasured(820, "tr")).toBe("820 ms");
    expect(formatMeasured(0.4, "en")).toBe("<1 ms");
  });

  it("moves to seconds where the rounded milliseconds reach a whole second", () => {
    expect(formatMeasured(999.6, "en")).toBe("1.0 s");
    expect(formatMeasured(999, "en")).toBe("999 ms");
  });

  it("is null for no time: a missing, zero or negative value (never 0)", () => {
    expect(formatMeasured(0, "en")).toBeNull();
    expect(formatMeasured(null, "en")).toBeNull();
    expect(formatMeasured(Number.NaN, "en")).toBeNull();
    expect(formatMeasured(-5, "en")).toBeNull();
  });
});

describe("cardKind", () => {
  it("is the first answer, a revision in the writing, then 'Draft → Revised'", () => {
    expect(cardKind(seat(), stage())).toEqual({ key: "answer", round: 1 });
    // A critique does not make a card of its own: the seat still holds its answer.
    expect(cardKind(seat({ kind: "critique", status: "done" }), stage({ phase: "critique" }))).toEqual({ key: "answer", round: 1 });
    expect(cardKind(seat({ status: "writing", kind: "revision" }), stage({ phase: "revise", round: 2 }))).toEqual({ key: "revising", round: 2 });
    expect(cardKind(seat({ version: 2, status: "done" }), stage({ phase: "critique", round: 2 })).key).toBe("revised");
  });
});

describe("tablePhase", () => {
  it("says Ready in a preview and Starting in a session that has not begun", () => {
    expect(tablePhase(stage(), false)).toBe("ready");
    expect(tablePhase(stage(), true)).toBe("starting");
    expect(tablePhase(stage({ status: "running" }), false)).toBe("starting");
  });

  it("answers: Thinking until a seat has text, then Writing", () => {
    const answer = stage({ phase: "answer", status: "running" });
    expect(tablePhase(answer, true)).toBe("thinking");
    expect(tablePhase(stage({ phase: "answer", status: "running" }, [{ stream: { phase: "answer", raw: "x" } }]), true)).toBe("writing");
    expect(tablePhase(stage({ phase: "answer", status: "running" }, [{ status: "done" }]), true)).toBe("writing");
  });

  it("critiques: Reading, then leaving notes; the rest by phase", () => {
    expect(tablePhase(stage({ phase: "critique", status: "running" }), true)).toBe("reading");
    expect(tablePhase(stage({ phase: "critique", status: "running" }, [{ stream: { phase: "critique", raw: "[" } }]), true)).toBe("noting");
    expect(tablePhase(stage({ phase: "revise", status: "running" }), true)).toBe("revising");
    expect(tablePhase(stage({ phase: "score", status: "running" }), true)).toBe("scoring");
    expect(tablePhase(stage({ phase: "referee", status: "running" }), true)).toBe("summarizing");
    expect(tablePhase(stage({ phase: "done", status: "completed" }), true)).toBe("result");
    expect(tablePhase(stage({ phase: "failed", status: "failed" }), true)).toBe("failed");
  });
});

describe("cardLines", () => {
  it("is fixed by the seat count, the room and the screen", () => {
    expect(cardLines({ count: 3, compact: false, stack: false, preview: false })).toBe(7);
    expect(cardLines({ count: 4, compact: true, stack: false, preview: false })).toBe(6);
    expect(cardLines({ count: 6, compact: false, stack: false, preview: false })).toBe(5);
    expect(cardLines({ count: 6, compact: true, stack: false, preview: false })).toBe(5);
    expect(cardLines({ count: 3, compact: false, stack: true, preview: false })).toBe(6);
    expect(cardLines({ count: 6, compact: false, stack: true, preview: true })).toBe(1);
  });
});

describe("finishedSeats", () => {
  it("counts the seats that are done, never a failed one (ui-ux-v4 §4.1)", () => {
    expect(finishedSeats(stage())).toBe(0);
    expect(finishedSeats(stage({}, [{ status: "done" }, { status: "failed" }, { status: "writing" }]))).toBe(1);
    expect(finishedSeats(stage({}, [{ status: "done" }, { status: "writing", failed: true }, { status: "done" }]))).toBe(2);
  });
});

describe("agent names", () => {
  it("has six per language, and the demo's four are the first four", () => {
    expect(SEAT_AGENT_NAMES.en).toHaveLength(6);
    expect(SEAT_AGENT_NAMES.tr).toHaveLength(6);
    for (const locale of LOCALES) expect(SEAT_AGENT_NAMES[locale], locale).toHaveLength(6);
    expect(agentName("en", 1)).toBe("Birch");
    expect(agentName("tr", 5)).toBe("Yosun");
  });

  it("numbers the models that two seats share, and leaves an empty name empty", () => {
    expect(modelLabels(["A", "B", "A"], 3)).toEqual(["A · 1", "B", "A · 2"]);
    expect(modelLabels(["A", ""], 2)).toEqual(["A", ""]);
    expect(modelLabels(["A"], 3)).toEqual(["A", "", ""]);
    expect(modelLabels(["  A ", "A"], 2)).toEqual(["A · 1", "A · 2"]);
  });
});

describe("stageModeForWidth", () => {
  it("is a list under 640, a grid under 1024, the ring above", () => {
    expect(stageModeForWidth(390)).toBe("stack");
    expect(stageModeForWidth(639)).toBe("stack");
    expect(stageModeForWidth(640)).toBe("grid");
    expect(stageModeForWidth(1023)).toBe("grid");
    expect(stageModeForWidth(1024)).toBe("ring");
  });
});


describe("a stopped stage", () => {
  const failed = (message: string): StageState => stage({ status: "failed", phase: "failed", failure: message });

  it("is told from a failure by its message, and the table says stopped, not failed", () => {
    expect(stageStopped(failed("answer.1.2 failed: Cancelled"))).toBe(true);
    expect(stageStopped(failed("answer.1.2 failed: HTTP 500"))).toBe(false);
    expect(stageStopped(stage())).toBe(false);
    expect(tablePhase(failed("answer.1.2 failed: Cancelled"), true)).toBe("stopped");
    expect(tablePhase(failed("answer.1.2 failed: HTTP 500"), true)).toBe("failed");
  });

  it("reads a failed seat as stopped only when the session was stopped", () => {
    expect(seatStatusKey(seat({ status: "failed" }), 0, true)).toBe("stopped");
    expect(seatStatusKey(seat({ status: "failed" }), 0, false)).toBe("failed");
    expect(seatStatusKey(seat({ status: "done" }), 0, true)).toBe("done");
  });
});
