import { describe, expect, it } from "vitest";
import { parseDemoRecording } from "./demoRecording.ts";
import { createMockModel } from "./mockModel.ts";
import { diffRatio } from "./diff.ts";
import { classOf, createUlid, levelOf } from "./events.ts";
import { checkDecisions, checkScores, clampScore, readDecisions, readScores } from "./parse.ts";
import { assignLabels, labelAt, mulberry32, shuffle } from "./prng.ts";
import { kendallW, median, rankSeats } from "./rank.ts";
import { exportNdjson, MIN_SECRET_LENGTH, redactText, redactValue } from "./redact.ts";
import type { CouncilEvent } from "./types.ts";
import { numbersIn, summaryFaithful, whyWinner } from "./why.ts";

describe("prng", () => {
  it("repeats a shuffle for the same seed and keeps single-item lists", () => {
    const left = shuffle(["A", "B", "C", "D"], mulberry32(4));
    const right = shuffle(["A", "B", "C", "D"], mulberry32(4));
    expect(left).toEqual(right);
    expect(shuffle(["only"], mulberry32(1))).toEqual(["only"]);
    expect(assignLabels(3, mulberry32(2))).toHaveLength(3);
    expect(() => labelAt(["A"], 3)).toThrow(/Missing label/);
  });
});

describe("rank", () => {
  it("uses median, then Borda, then seat id", () => {
    expect(median([])).toBe(0);
    expect(median([4])).toBe(4);
    expect(median([1, 9])).toBe(5);
    expect(median([1, 100, 3])).toBe(3);
    const ranked = rankSeats(
      [0, 1, 2],
      [
        { voterSeat: 0, targetSeat: 1, score: 10 },
        { voterSeat: 0, targetSeat: 2, score: 8 },
        { voterSeat: 1, targetSeat: 0, score: 7 },
        { voterSeat: 1, targetSeat: 2, score: 9 },
        { voterSeat: 0, targetSeat: 0, score: 1 },
        { voterSeat: 2, targetSeat: 9, score: 10 },
      ],
    );
    expect(ranked[0]?.seat).toBe(1);
    expect(ranked.find((row) => row.seat === 0)?.votes).toBe(1);
    expect(kendallW([0], [])).toBeNull();
    expect(kendallW([0, 1], [{ voterSeat: 0, targetSeat: 1, score: 5 }])).toBeNull();
    const w = kendallW(
      [0, 1],
      [
        { voterSeat: 0, targetSeat: 1, score: 9 },
        { voterSeat: 1, targetSeat: 0, score: 4 },
      ],
    );
    expect(w).not.toBeNull();
  });
});

describe("parse", () => {
  it("reads structured scores and JSON text, and drops bad rows", () => {
    expect(clampScore(Number.NaN)).toBeNull();
    expect(clampScore(0)).toBe(1);
    expect(clampScore(10.4)).toBe(10);
    expect(
      readScores({
        text: "",
        scores: [
          { targetLabel: " A ", score: 8, issue: " x " },
          { targetLabel: "  ", score: 3, issue: "nope" },
        ],
      }),
    ).toEqual([{ targetLabel: "A", score: 8, issue: "x" }]);
    expect(
      readScores({
        text: 'noise [{"targetLabel":"B","score":4,"issue":"gap"}, {"targetLabel":1}, {"nope":true}]',
      }),
    ).toEqual([{ targetLabel: "B", score: 4, issue: "gap" }]);
    expect(readScores({ text: 'x [null, [1], 5, {"targetLabel":"C","score":2}]' })).toEqual([
      { targetLabel: "C", score: 2, issue: "" },
    ]);
    expect(readScores({ text: "not json" })).toEqual([]);
    expect(readScores({ text: '{"targetLabel":"B"}' })).toEqual([]);
    expect(readScores({ text: "[unclosed" })).toEqual([]);
    expect(
      readDecisions({
        text: "",
        decisions: [
          { targetLabel: "A", verdict: "accept", reason: " yes " },
          { targetLabel: "B", verdict: "partial", reason: " " },
          { targetLabel: "C", verdict: "reject" as const, reason: "no" },
        ],
      }).map((item) => item.verdict),
    ).toEqual(["accept", "reject"]);
    expect(
      readDecisions({
        text: '[{"targetLabel":"Q","verdict":"partial","reason":"half"},{"targetLabel":"Q","verdict":"nope","reason":"x"}]',
      }),
    ).toEqual([{ targetLabel: "Q", verdict: "partial", reason: "half" }]);
    expect(readDecisions({ text: "[]" })).toEqual([]);
    expect(
      readDecisions({
        text: "",
        decisions: [{ targetLabel: "A", verdict: "maybe" as never, reason: "unsure" }],
      }),
    ).toEqual([]);
    expect(
      readDecisions({ text: '[null, {"targetLabel":"A","verdict":"accept","reason":3}]' }),
    ).toEqual([]);
  });
});

describe("parse checks", () => {
  it("wants one valid decision per critique and names what is missing", () => {
    const response = {
      text: "",
      decisions: [
        { targetLabel: "B", verdict: "reject" as const, reason: "no" },
        { targetLabel: "B", verdict: "accept" as const, reason: "later duplicate" },
        { targetLabel: "Z", verdict: "accept" as const, reason: "not asked" },
      ],
    };
    expect(checkDecisions(response, ["B"])).toEqual({
      decisions: [{ targetLabel: "B", verdict: "reject", reason: "no" }],
      issues: [],
    });
    expect(checkDecisions(response, ["A", "B"]).issues).toEqual(["missing_decision:A"]);
    expect(checkDecisions({ text: "no json" }, ["A", "B"]).issues).toEqual([
      "missing_decision:A",
      "missing_decision:B",
    ]);
    expect(
      checkDecisions({ text: '[{"targetLabel":"A","verdict":"partial","reason":"half"}]' }, ["A"])
        .decisions,
    ).toHaveLength(1);
  });

  it("keeps votes for other labels and reports every problem row", () => {
    const check = checkScores(
      {
        text: "",
        scores: [
          { targetLabel: "A", score: 3, issue: "me" },
          { targetLabel: "B", score: 12, issue: "big" },
          { targetLabel: "B", score: 2, issue: "again" },
          { targetLabel: "Q", score: 5, issue: "who" },
          { targetLabel: "C", score: Number.NaN, issue: "nan" },
        ],
      },
      "A",
      ["B", "C"],
    );
    expect(check.votes).toEqual([{ targetLabel: "B", score: 10, issue: "big" }]);
    expect(check.issues).toEqual([
      "self:A",
      "duplicate:B",
      "unknown_label:Q",
      "bad_score:C",
      "missing_score:C",
    ]);
    expect(checkScores({ text: "[]" }, "A", []).issues).toEqual([]);
  });
});

describe("events and diff", () => {
  it("classifies trace types and levels", () => {
    expect(classOf("call.delta")).toBe("trace");
    expect(classOf("call.raw")).toBe("trace");
    expect(classOf("call.stderr")).toBe("trace");
    expect(classOf("answer.submitted")).toBe("core");
    expect(levelOf("call.failed")).toBe("error");
    expect(levelOf("parse.failed")).toBe("warn");
    expect(levelOf("call.raw")).toBe("debug");
    expect(levelOf("session.started")).toBe("info");
  });

  it("builds sortable ULIDs", () => {
    const random = new Uint8Array(16).fill(31);
    const early = createUlid(0, random);
    const late = createUlid(1_700_000_000_000, random);
    expect(early).toBe(`0000000000${"Z".repeat(16)}`);
    expect(late).toHaveLength(26);
    expect(late > early).toBe(true);
    expect(createUlid(-5, new Uint8Array(0))).toBe("0".repeat(26));
  });

  it("measures how much of a text changed", () => {
    expect(diffRatio("", "")).toBe(0);
    expect(diffRatio("same words here", "same words here")).toBe(0);
    expect(diffRatio("a b c d", "a b x d")).toBe(0.25);
    expect(diffRatio("a b", "c d")).toBe(1);
    expect(diffRatio("", "new text")).toBe(1);
    expect(diffRatio("a b c", "a b c d e")).toBe(0.25);
    const left = Array.from({ length: 2500 }, (_, index) => `w${index}`).join(" ");
    const right = Array.from({ length: 2500 }, (_, index) => `x${index}`).join(" ");
    expect(diffRatio(`start ${left} end`, `start ${right} end`)).toBeCloseTo(1 - 2 / 5004, 3);
    const shuffled = [...left.split(" ")].reverse().join(" ");
    expect(diffRatio(left, shuffled)).toBeLessThan(0.01);
  });
});

describe("redactValue keys and threshold (AGE-24)", () => {
  const KEY = "plain-vault-key-1234567890";

  it("scrubs object key names, not only values", () => {
    const out = redactValue({ [KEY]: 1, nested: { [`x ${KEY}`]: "ok" } }, [KEY]) as Record<string, unknown>;
    const dump = JSON.stringify(out);
    expect(dump).not.toContain(KEY);
    expect(out["[REDACTED]"]).toBe(1);
    expect(dump).toContain("x [REDACTED]");
  });

  it("keeps both entries when two keys scrub to the same name", () => {
    const out = redactValue({ [KEY]: 1, [`${KEY}${KEY}`]: 2, [`z ${KEY}`]: 3, [`${KEY}!`]: 4 }, [KEY]) as Record<string, unknown>;
    expect(Object.keys(out)).toEqual(["[REDACTED]", "[REDACTED][REDACTED]", "z [REDACTED]", "[REDACTED]!"]);
    const dup = redactValue({ [KEY]: "a", "sk-ant-abcdefghij": "b", "sk-ant-klmnopqrst": "c" }, [KEY]) as Record<string, unknown>;
    expect(Object.keys(dup)).toEqual(["[REDACTED]", "[REDACTED]#2", "[REDACTED]#3"]);
    expect(Object.values(dup)).toEqual(["a", "b", "c"]);
    expect(JSON.stringify(dup)).not.toContain(KEY);
  });

  it("masks the whole value of a credential-named field, whatever it looks like", () => {
    const out = redactValue(
      {
        apiKey: "hunter2",
        headers: { Authorization: "Basic dXNlcjpwYXNz", "x-api-key": "short" },
        password: "pw",
        token: "",
        maxTokens: 512,
        tokens: "not a credential name",
        usage: { totalTokens: 9 },
      },
      [],
    );
    expect(out).toEqual({
      apiKey: "[REDACTED]",
      headers: { Authorization: "[REDACTED]", "x-api-key": "[REDACTED]" },
      password: "[REDACTED]",
      token: "",
      maxTokens: 512,
      tokens: "not a credential name",
      usage: { totalTokens: 9 },
    });
  });

  it("replaces caller secrets of at least MIN_SECRET_LENGTH chars verbatim, shorter ones never", () => {
    expect(MIN_SECRET_LENGTH).toBe(8);
    expect(redactText("the cat sat", ["cat"])).toBe("the cat sat");
    expect(redactText("a 1234567 b", ["1234567"])).toBe("a 1234567 b");
    expect(redactText("a 12345678 b", ["12345678"])).toBe("a [REDACTED] b");
    // Known key shapes are caught by pattern whatever the caller passed.
    expect(redactText("k sk-ant-x", [])).toBe("k [REDACTED]");
  });
});

describe("redact and summary gates", () => {
  it("strips known key shapes, flagged args, and the home directory", () => {
    const home = process.env.HOME ?? "";
    const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyIn0.signature";
    const raw = [
      `${home}/secret`,
      "sk-ant-abc123456",
      "sk-or-abc123456",
      "sk-live-abc123456",
      "xai-secretvalue",
      "github_pat_abcdefghijklmnopqrst",
      "ghp_abcdefghijklmnopqrst",
      "AIzaSyabcdefghijklmnopqrst",
      "Bearer abc.def-ghi",
      jwt,
      "--api-key sk-live",
      "--token=hunter2hunter2",
      "short",
    ].join(" ");
    const redacted = redactText(raw, ["hunter2hunter2", "tiny"]);
    expect(redacted).not.toContain(home);
    expect(redacted).not.toContain("sk-ant-");
    expect(redacted).not.toContain("sk-or-");
    expect(redacted).not.toContain("sk-live");
    expect(redacted).not.toContain("ghp_");
    expect(redacted).not.toContain("github_pat_");
    expect(redacted).not.toContain("AIza");
    expect(redacted).not.toContain("Bearer");
    expect(redacted).not.toContain("eyJ");
    expect(redacted).toContain("--api-key [REDACTED]");
    expect(redacted).toContain("--token=[REDACTED]");
    expect(redacted).toContain("short");
    const previous = process.env.HOME;
    process.env.HOME = "";
    expect(redactText("/tmp/plain")).toBe("/tmp/plain");
    process.env.HOME = "x";
    expect(redactText("x/file")).toBe("x/file");
    if (previous === undefined) delete process.env.HOME;
    else process.env.HOME = previous;

    const event: CouncilEvent = {
      v: 1,
      sid: "01TEST",
      seq: 1,
      ts: 1,
      t: 1,
      type: "log",
      cls: "core",
      lvl: "info",
      round: null,
      phase: null,
      seat: null,
      call: null,
      att: null,
      parent: null,
      data: {
        ok: true,
        empty: null,
        nested: ["sk-ant-zzzzzzzz"],
        extra: undefined,
      },
    };
    const ndjson = exportNdjson([event]);
    expect(ndjson).toContain("[REDACTED]");
    expect(ndjson).not.toContain("sk-ant-zzzzzzzz");
    expect(ndjson).toContain('"ok":true');
  });

  it("rejects summaries that add numbers or run long", () => {
    expect(numbersIn("no digits")).toEqual([]);
    expect(summaryFaithful("year 2024.", "2024")).toEqual({ ok: true });
    expect(summaryFaithful("The cited year is 2024 in this source.", "1999")).toEqual({
      ok: false,
      reason: "number_not_in_source",
    });
    expect(summaryFaithful("short source text", "   ")).toEqual({ ok: false, reason: "empty" });
    expect(summaryFaithful("short", "this summary is far too long for the source")).toEqual({
      ok: false,
      reason: "too_long",
    });
    expect(whyWinner(0, 8, "en")).toBe("Seat 1 leads with median 8.");
    expect(whyWinner(1, 7.5, "tr")).toBe("Koltuk 2 medyan 7.5 ile önde.");
  });
});

describe("mock model", () => {
  it("covers every phase without a network", async () => {
    const model = createMockModel(3);
    const answer = await model.complete({
      phase: "answer",
      round: 1,
      seat: 0,
      question: "Q",
      prompt: "p",
    });
    expect(answer.text).toContain("seed 3");
    expect(answer.text).not.toMatch(/seat/i);
    const scored = await model.complete({
      phase: "critique",
      round: 1,
      seat: 1,
      question: "Q",
      prompt: "p",
      targets: [{ seat: 0, label: "A" }],
    });
    expect(scored.scores).toHaveLength(1);
    const bare = await model.complete({
      phase: "critique",
      round: 1,
      seat: 1,
      question: "Q",
      prompt: "p",
    });
    expect(bare.scores).toEqual([]);
    const revised = await model.complete({
      phase: "revise",
      round: 2,
      seat: 0,
      question: "Q",
      prompt: "p",
      previousText: "old",
      critiques: [{ fromSeat: 1, fromLabel: "B", score: 9, issue: "add a source" }],
    });
    expect(revised.decisions?.[0]?.verdict).toBe("accept");
    const partial = await model.complete({
      phase: "revise",
      round: 2,
      seat: 0,
      question: "Q",
      prompt: "p",
      critiques: [{ fromSeat: 1, fromLabel: "B", score: 8, issue: "trim" }],
    });
    expect(partial.decisions?.[0]?.verdict).toBe("partial");
    const rejected = await model.complete({
      phase: "revise",
      round: 2,
      seat: 0,
      question: "Q",
      prompt: "p",
    });
    expect(rejected.decisions).toEqual([]);
    const summary = await model.complete({
      phase: "referee",
      round: 2,
      seat: "hakem",
      question: "Q",
      prompt: "p",
      sourceText: "abcdef",
    });
    expect(summary.text.startsWith("Summary:")).toBe(true);
    const repair = await model.complete({
      phase: "referee",
      round: 2,
      seat: "hakem",
      question: "Q",
      prompt: "p",
      sourceText: "",
      repair: true,
    });
    expect(repair.text).toBe("");
  });
});

describe("demo recording", () => {
  it("accepts the fixture shape and rejects junk", () => {
    const sample = {
      kind: "agent-council/demo-session",
      v: 1,
      generatedWith: "mock",
      note: "Cheap-model recordings can replace this fixture later.",
      events: [{ type: "session.created" }],
    };
    expect(parseDemoRecording(sample).events).toHaveLength(1);
    expect(() => parseDemoRecording(null)).toThrow(/object/);
    expect(() => parseDemoRecording([])).toThrow(/object/);
    expect(() => parseDemoRecording({ kind: "other", v: 1 })).toThrow(/unsupported/);
    expect(() =>
      parseDemoRecording({
        kind: "agent-council/demo-session",
        v: 1,
        generatedWith: 1,
        note: "n",
        events: [],
      }),
    ).toThrow(/note/);
    expect(() =>
      parseDemoRecording({
        kind: "agent-council/demo-session",
        v: 1,
        generatedWith: "mock",
        note: "n",
        events: "nope",
      }),
    ).toThrow(/events/);
  });
});
