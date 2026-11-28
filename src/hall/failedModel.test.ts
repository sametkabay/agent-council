import { describe, expect, it } from "vitest";
import { createModelEntry } from "@/models/types";
import { testConfig, testModels } from "@/testing/testConfig";
import { testModelTarget } from "./failedModel.ts";

const SEATS = [
  { provider: "openai", model: "alpha" },
  { provider: "openai", model: "beta" },
  { provider: "anthropic", model: "gamma" },
] as const;

describe("testModelTarget", () => {
  const config = testConfig({ seats: SEATS });
  const library = testModels(SEATS);

  it("points at the library row of the seat that failed", () => {
    expect(testModelTarget(config, 1, library)).toEqual({ show: true, modelId: library[1]?.id });
    expect(testModelTarget(config, 2, library)).toEqual({ show: true, modelId: library[2]?.id });
  });

  it("matches by provider and model id, not by library id: a session keeps its own copy", () => {
    const later = [createModelEntry({ label: "Beta, renamed", provider: "openai", model: "beta" }, { now: 5, id: "m-other" })];
    expect(testModelTarget(config, 1, later)).toEqual({ show: true, modelId: "m-other" });
  });

  it("opens the Models tab alone when no seat is to blame", () => {
    expect(testModelTarget(config, null, library)).toEqual({ show: true, modelId: null });
    expect(testModelTarget(config, 9, library)).toEqual({ show: true, modelId: null });
  });

  it("hides the button when the model is not in the library any more", () => {
    expect(testModelTarget(config, 1, [library[0]!, library[2]!])).toEqual({ show: false, modelId: null });
    expect(testModelTarget(config, 0, [])).toEqual({ show: false, modelId: null });
  });
});
