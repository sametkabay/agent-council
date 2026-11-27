import type { CouncilProfileConfig, ProviderId } from "@/core/config";
import { createInitialSetup, draftToConfig, withAgentCount } from "@/hall/setup";
import { createModelEntry, type ModelEntry } from "@/models/types";

export interface ModelSpec {
  provider: ProviderId;
  model: string;
}

export interface TestConfigOptions {
  /** One spec for every seat, or one per seat. Defaults to `openai` / `m`. */
  seats?: ModelSpec | readonly ModelSpec[];
  /** `"none"` for no referee, or the model the referee uses. */
  referee?: "none" | ModelSpec;
  agentCount?: number;
  rounds?: number;
  lang?: "en" | "tr";
  theme?: "light" | "dark";
}

let serial = 0;

/** Library entries for the given specs, with ids that do not repeat inside a test run. */
export function testModels(specs: readonly ModelSpec[]): ModelEntry[] {
  return specs.map((spec) => {
    serial += 1;
    return createModelEntry({ label: spec.model, provider: spec.provider, model: spec.model }, { now: 1000 + serial, id: `m-t${serial}` });
  });
}

/** A valid session config built the way the app builds one: from library entries through the composer draft. */
export function testConfig(options: TestConfigOptions = {}): CouncilProfileConfig {
  const agentCount = options.agentCount ?? 3;
  const seats = Array.isArray(options.seats) ? options.seats : Array.from({ length: agentCount }, () => (options.seats ?? { provider: "openai", model: "m" }) as ModelSpec);
  const referee = options.referee ?? "none";
  const entries = testModels([...seats.slice(0, agentCount), ...(referee === "none" ? [] : [referee])]);
  let draft = withAgentCount(createInitialSetup(), agentCount);
  const seatIds = draft.seatModelIds.map((_, index) => (index < agentCount ? (entries[index]?.id ?? null) : null));
  draft = { ...draft, seatModelIds: seatIds, rounds: options.rounds ?? draft.rounds, referee: referee === "none" ? "none" : (entries[agentCount]?.id ?? "none") };
  return draftToConfig(draft, entries, { lang: options.lang ?? "en", theme: options.theme ?? "dark" });
}
