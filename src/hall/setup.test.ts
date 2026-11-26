import { describe, expect, it } from "vitest";
import { PROVIDER_LIST } from "@/providers-http";
import { LIMITS } from "@/core/types";
import { describeIssue } from "./issues.ts";
import {
  configToDraft,
  createInitialSetup,
  draftToConfig,
  estimateCalls,
  seatProfileId,
  validateSetup,
  withAgentCount,
  withRounds,
  type SetupDraft,
} from "./setup.ts";

const always = () => true;
const never = () => false;
const options = { lang: "en", theme: "dark" } as const;

function ready(): SetupDraft {
  const draft = createInitialSetup();
  draft.seats = draft.seats.map((_, index) => ({
    provider: index % 2 === 0 ? "openai" : "anthropic",
    model: `model-${index}`,
  }));
  draft.referee = { mode: "model", provider: "gemini", model: "ref-model" };
  return draft;
}

describe("there is no default model", () => {
  it("a fresh setup has documented N and R, and nothing else chosen", () => {
    const draft = createInitialSetup();
    expect(draft.agentCount).toBe(3);
    expect(draft.rounds).toBe(2);
    expect(draft.seats).toHaveLength(LIMITS.maxAgents);
    for (const seat of draft.seats) expect(seat).toEqual({ provider: "", model: "" });
    expect(draft.referee).toEqual({ mode: "unset" });
  });

  it("a fresh setup cannot start and says why, including the referee", () => {
    const issues = validateSetup(createInitialSetup(), always);
    expect(issues.map((issue) => issue.code)).toContain("referee_unset");
    expect(issues.filter((issue) => issue.code === "seat_provider")).toHaveLength(3);
    expect(issues.filter((issue) => issue.code === "seat_model")).toHaveLength(3);
  });

  it("with seats filled but no referee choice, the session still does not start", () => {
    const draft = { ...ready(), referee: { mode: "unset" } } as SetupDraft;
    expect(validateSetup(draft, always)).toEqual([{ code: "referee_unset" }]);
    expect(() => draftToConfig(draft, options)).toThrow("choose a referee");
  });

  it("'no referee' is an explicit choice that starts, and saves as null", () => {
    const draft = { ...ready(), referee: { mode: "none" } } as SetupDraft;
    expect(validateSetup(draft, always)).toEqual([]);
    expect(draftToConfig(draft, options).referee.profileId).toBeNull();
  });

  it("no provider list entry carries a model to pre-fill", () => {
    for (const provider of PROVIDER_LIST) expect("model" in provider).toBe(false);
  });
});

describe("validateSetup", () => {
  it("is empty for a complete setup", () => {
    expect(validateSetup(ready(), always)).toEqual([]);
  });

  it("only checks the seats in use", () => {
    const draft = withAgentCount(ready(), 2);
    draft.seats[5] = { provider: "", model: "" };
    expect(validateSetup(draft, always)).toEqual([]);
  });

  it("asks for a key per provider in use, once", () => {
    const issues = validateSetup(ready(), never);
    expect(issues.map((issue) => issue.code)).toEqual(["key_missing", "key_missing", "key_missing"]);
    expect(issues.map((issue) => (issue as { provider: string }).provider).sort()).toEqual([
      "anthropic",
      "gemini",
      "openai",
    ]);
  });

  it("an incomplete referee model is reported", () => {
    const draft = { ...ready(), referee: { mode: "model", provider: "", model: " " } } as SetupDraft;
    expect(validateSetup(draft, always).map((issue) => issue.code)).toEqual(["referee_provider", "referee_model"]);
  });

  it("every issue has a message in both languages", () => {
    const issues = [
      ...validateSetup(createInitialSetup(), never),
      { code: "referee_provider" as const },
      { code: "referee_model" as const },
      { code: "key_missing" as const, provider: "openai" as const },
    ];
    for (const issue of issues) {
      for (const locale of ["en", "tr"] as const) {
        expect(describeIssue(locale, issue).length).toBeGreaterThan(3);
      }
    }
  });
});

describe("limits and cost", () => {
  it("clamps agents to 2–6 and rounds to 2–4", () => {
    expect(withAgentCount(createInitialSetup(), 1).agentCount).toBe(2);
    expect(withAgentCount(createInitialSetup(), 9).agentCount).toBe(6);
    expect(withRounds(createInitialSetup(), 0).rounds).toBe(2);
    expect(withRounds(createInitialSetup(), 7).rounds).toBe(4);
    expect(withRounds(createInitialSetup(), 3.4).rounds).toBe(3);
  });

  it("2·N·R protocol calls", () => {
    expect(estimateCalls(3, 2)).toBe(12);
    expect(estimateCalls(6, 4)).toBe(48);
  });
});

describe("saved as config@1", () => {
  it("round-trips through the schema", () => {
    const config = draftToConfig(withAgentCount(ready(), 4), options);
    expect(config.version).toBe(1);
    expect(config.defaults.seats).toEqual([0, 1, 2, 3].map(seatProfileId));
    expect(config.referee).toEqual({ profileId: "referee", summarizeOverChars: 2400 });
    expect(config.ui).toEqual({ theme: "dark" });
    const back = configToDraft(config);
    expect(back.agentCount).toBe(4);
    expect(back.seats.slice(0, 4)).toEqual(ready().seats.slice(0, 4));
    expect(back.referee).toEqual({ mode: "model", provider: "gemini", model: "ref-model" });
    expect(configToDraft(draftToConfig({ ...ready(), referee: { mode: "none" } }, options)).referee).toEqual({
      mode: "none",
    });
  });

  it("holds no key: the config JSON has no secret-looking field", () => {
    const text = JSON.stringify(draftToConfig(ready(), options));
    expect(text).not.toMatch(/api[-_]?key|token|secret|authorization/i);
  });

  it("refuses to save a draft that cannot start", () => {
    expect(() => draftToConfig(createInitialSetup(), options)).toThrow("no provider");
    const noRefProvider = { ...ready(), referee: { mode: "model", provider: "", model: "m" } } as SetupDraft;
    expect(() => draftToConfig(noRefProvider, options)).toThrow("referee has no provider");
    const blankModel = ready();
    blankModel.seats[0] = { provider: "openai", model: "  " };
    expect(() => draftToConfig(blankModel, options)).toThrow();
  });
});
