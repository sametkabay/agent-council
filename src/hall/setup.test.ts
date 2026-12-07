import { describe, expect, it } from "vitest";
import { LOCALES } from "@/i18n";
import { PROVIDER_LIST } from "@/providers-http";
import { LIMITS } from "@/core/types";
import { parseComposer } from "@/models/composer";
import { createModelEntry, type ModelEntry } from "@/models/types";
import { describeIssue } from "./issues.ts";
import {
  assignSameModel,
  clearSeats,
  createInitialSetup,
  distributeModels,
  draftToConfig,
  estimateCalls,
  fromComposerRecord,
  repeatedModel,
  seatProfileId,
  toComposerRecord,
  validateSetup,
  withAgentCount,
  withReferee,
  withRounds,
  withSeat,
  engineLang,
  type SetupDraft,
} from "./setup.ts";

const options = { lang: "en", theme: "dark" } as const;

function library(): ModelEntry[] {
  const specs = [
    { provider: "openai", model: "model-0" },
    { provider: "anthropic", model: "model-1" },
    { provider: "gemini", model: "ref-model" },
    { provider: "ollama", model: "local" },
  ] as const;
  return specs.map((spec, index) => createModelEntry({ label: `Label ${index}`, ...spec }, { now: 10 + index, id: `m-lib${index}` }));
}

const models = library();
const hasAll = () => true;
const hasNone = () => false;
const check = (draft: SetupDraft, question = "Q?", hasKey: (keyRef: string) => boolean = hasAll) =>
  validateSetup(draft, { question, models, hasKey });

function ready(): SetupDraft {
  const draft = createInitialSetup();
  return {
    ...draft,
    seatModelIds: draft.seatModelIds.map((_, index) => (index % 2 === 0 ? "m-lib0" : "m-lib1")),
    referee: "m-lib2",
  };
}

describe("there is no default model", () => {
  it("a fresh setup has documented N and R, and nothing else chosen", () => {
    const draft = createInitialSetup();
    expect(draft.agentCount).toBe(3);
    expect(draft.rounds).toBe(2);
    expect(draft.seatModelIds).toHaveLength(LIMITS.maxAgents);
    for (const seat of draft.seatModelIds) expect(seat).toBeNull();
    expect(draft.referee).toBe("unset");
  });

  it("a fresh setup cannot start and says why, including the referee", () => {
    const issues = check(createInitialSetup(), "");
    expect(issues.map((issue) => issue.code)).toContain("referee_unset");
    expect(issues.map((issue) => issue.code)).toContain("question_empty");
    expect(issues.filter((issue) => issue.code === "seat_empty")).toHaveLength(3);
  });

  it("with seats filled but no referee choice, the session still does not start", () => {
    const draft = withReferee(ready(), "unset");
    expect(check(draft)).toEqual([{ code: "referee_unset" }]);
    expect(() => draftToConfig(draft, models, options)).toThrow("choose a referee");
  });

  it("'no referee' is an explicit choice that starts, and saves as null", () => {
    const draft = withReferee(ready(), "none");
    expect(check(draft)).toEqual([]);
    expect(draftToConfig(draft, models, options).referee.profileId).toBeNull();
  });

  it("no provider list entry carries a model to pre-fill", () => {
    for (const provider of PROVIDER_LIST) expect("model" in provider).toBe(false);
  });
});

describe("validateSetup", () => {
  it("is empty for a complete setup", () => {
    expect(check(ready())).toEqual([]);
  });

  it("a blank question blocks the start", () => {
    expect(check(ready(), "   ")).toEqual([{ code: "question_empty" }]);
  });

  it("only checks the seats in use", () => {
    const draft = withSeat(withAgentCount(ready(), 2), 5, null);
    expect(check(draft)).toEqual([]);
  });

  it("asks for a key per key slot in use, once", () => {
    const issues = check(ready(), "Q?", hasNone);
    expect(issues.map((issue) => issue.code)).toEqual(["key_missing", "key_missing", "key_missing"]);
    const slots = issues.map((issue) => (issue as { keyRef: string }).keyRef).sort();
    expect(slots).toEqual(["anthropic", "gemini", "openai"]);
    // Seats 0 and 2 share the OpenAI slot: one line, naming the one model.
    const openai = issues.find((issue) => issue.code === "key_missing" && issue.keyRef === "openai");
    expect(openai).toMatchObject({ provider: "openai", modelIds: ["m-lib0"] });
  });

  it("a model that needs no key never asks for one", () => {
    const draft = { ...ready(), seatModelIds: ready().seatModelIds.map(() => "m-lib3"), referee: "none" } as SetupDraft;
    expect(check(draft, "Q?", hasNone)).toEqual([]);
  });

  it("a seat or the referee that points at a deleted model is reported", () => {
    const draft = withReferee(withSeat(ready(), 1, "m-gone"), "m-gone");
    expect(check(draft).map((issue) => issue.code)).toEqual(["seat_model_missing", "referee_model_missing"]);
    expect(check(draft)[0]).toEqual({ code: "seat_model_missing", seat: 1 });
  });

  it("every issue has a message in every language", () => {
    const issues = [
      ...check(createInitialSetup(), "", hasNone),
      { code: "seat_model_missing" as const, seat: 0 },
      { code: "referee_model_missing" as const },
      { code: "key_missing" as const, provider: "openai" as const, keyRef: "openai", modelIds: ["m-lib0"] },
    ];
    for (const issue of issues) {
      for (const locale of LOCALES) {
        expect(describeIssue(locale, issue).length).toBeGreaterThan(3);
      }
    }
    expect(describeIssue("en", { code: "seat_empty", seat: 2 })).toContain("3");
    expect(describeIssue("en", issues.at(-1)!)).toContain("OpenAI");
  });
});

describe("engineLang", () => {
  it("keeps the engine's two languages: Turkish stays Turkish, every other interface language is English", () => {
    expect(engineLang("tr")).toBe("tr");
    for (const locale of LOCALES.filter((value) => value !== "tr")) expect(engineLang(locale), locale).toBe("en");
  });

  it("writes only en or tr into the saved config, whatever the interface language", () => {
    const draft = { ...createInitialSetup(), seatModelIds: models.map((model) => model.id), agentCount: 4, referee: "none" as const };
    for (const locale of LOCALES) {
      const config = draftToConfig(draft, models, { lang: engineLang(locale), theme: "dark" });
      expect(config.defaults.lang, locale).toBe(locale === "tr" ? "tr" : "en");
    }
  });
});

describe("limits, cost and seat helpers", () => {
  it("clamps agents to 2–6 and rounds to 2–4", () => {
    expect(withAgentCount(createInitialSetup(), 1).agentCount).toBe(2);
    expect(withAgentCount(createInitialSetup(), 9).agentCount).toBe(6);
    expect(withRounds(createInitialSetup(), 0).rounds).toBe(2);
    expect(withRounds(createInitialSetup(), 7).rounds).toBe(4);
    expect(withRounds(createInitialSetup(), 3.4).rounds).toBe(3);
  });

  it("changing the agent count keeps what was chosen for the seats", () => {
    const wide = withAgentCount(withSeat(createInitialSetup(), 4, "m-lib1"), 2);
    expect(wide.seatModelIds[4]).toBe("m-lib1");
    expect(withAgentCount(wide, 6).seatModelIds[4]).toBe("m-lib1");
  });

  it("2·N·R protocol calls", () => {
    expect(estimateCalls(3, 2)).toBe(12);
    expect(estimateCalls(6, 4)).toBe(48);
  });

  it("'same model' copies seat 1, or the fallback when seat 1 is empty", () => {
    const first = assignSameModel(withSeat(createInitialSetup(), 0, "m-lib1"));
    expect(first.seatModelIds.every((id) => id === "m-lib1")).toBe(true);
    expect(assignSameModel(createInitialSetup(), "m-lib0").seatModelIds[3]).toBe("m-lib0");
    const none = createInitialSetup();
    expect(assignSameModel(none)).toBe(none);
  });

  it("'spread' walks the library in order, round and round; 'clear' empties every seat", () => {
    const spread = distributeModels(createInitialSetup(), models.slice(0, 2));
    expect(spread.seatModelIds.slice(0, 4)).toEqual(["m-lib0", "m-lib1", "m-lib0", "m-lib1"]);
    const same = createInitialSetup();
    expect(distributeModels(same, [])).toBe(same);
    expect(clearSeats(spread).seatModelIds.every((id) => id === null)).toBe(true);
  });

  it("notes a model that sits in more than two of the seats in use", () => {
    expect(repeatedModel(ready())).toBe(false);
    expect(repeatedModel(assignSameModel(withSeat(createInitialSetup(), 0, "m-lib0")))).toBe(true);
    expect(repeatedModel(withAgentCount(assignSameModel(withSeat(createInitialSetup(), 0, "m-lib0")), 2))).toBe(false);
  });
});

describe("saved as config@1, a snapshot of the library", () => {
  it("round-trips through the schema", () => {
    const config = draftToConfig(withAgentCount(ready(), 4), models, options);
    expect(config.version).toBe(1);
    expect(config.defaults.seats).toEqual([0, 1, 2, 3].map(seatProfileId));
    expect(config.referee).toEqual({ profileId: "referee", summarizeOverChars: 2400 });
    expect(config.ui).toEqual({ theme: "dark" });
    expect(config.profiles.map((profile) => profile.model)).toEqual(["model-0", "model-1", "model-0", "model-1", "ref-model"]);
    // The label travels with the snapshot, so a past session keeps its names.
    expect(config.profiles[0]).toMatchObject({ label: "Label 0", provider: "openai", keyRef: "openai" });
  });

  it("holds no key: the config JSON has no secret-looking field", () => {
    const text = JSON.stringify(draftToConfig(ready(), models, options));
    expect(text).not.toMatch(/api[-_]?key|token|secret|authorization/i);
  });

  it("refuses to save a draft that cannot start", () => {
    expect(() => draftToConfig(createInitialSetup(), models, options)).toThrow("no model");
    expect(() => draftToConfig(withSeat(ready(), 0, "m-gone"), models, options)).toThrow("not in the library");
    expect(() => draftToConfig(withReferee(ready(), "m-gone"), models, options)).toThrow("referee uses a model");
  });
});

describe("the composer record", () => {
  it("keeps agents, rounds, seats and referee, and nothing else", () => {
    const record = toComposerRecord(ready());
    expect(Object.keys(record).sort()).toEqual(["agentCount", "referee", "rounds", "seatModelIds", "version"]);
    const back = fromComposerRecord(parseComposer(JSON.parse(JSON.stringify(record)))!);
    expect(back).toEqual(ready());
  });

  it("pads a short seat list with empty seats", () => {
    const back = fromComposerRecord({ version: 1, agentCount: 2, rounds: 3, seatModelIds: ["m-lib1"], referee: "none" });
    expect(back.seatModelIds).toEqual(["m-lib1", null, null, null, null, null]);
    expect(back).toMatchObject({ agentCount: 2, rounds: 3, referee: "none" });
  });
});
