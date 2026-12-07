import {
  CONFIG_VERSION,
  parseConfig,
  type CouncilProfile,
  type CouncilProfileConfig,
} from "@/core/config";
import { LIMITS } from "@/core/types";
import type { Locale } from "@/i18n";
import type { ComposerRecord } from "@/models/composer";
import { toProfile } from "@/models/profile";
import type { ModelEntry } from "@/models/types";
import { effectiveAuth } from "@/providers-http";

/**
 * The referee is a required, explicit choice: there is no default and no suggestion (K-0012).
 * `"unset"` is the state before the user chose; `"none"` is the choice "no referee"; any other
 * value is the id of a model in the library.
 */
export type RefereeChoice = "unset" | "none" | (string & {});

export interface SetupDraft {
  agentCount: number;
  rounds: number;
  /** Always `LIMITS.maxAgents` slots, so changing the agent count keeps what was chosen. `null` is empty. */
  seatModelIds: Array<string | null>;
  referee: RefereeChoice;
}

export type SetupIssue =
  | { code: "question_empty" }
  | { code: "seat_empty"; seat: number }
  /** The seat holds a model id that is no longer in the library. */
  | { code: "seat_model_missing"; seat: number }
  | { code: "referee_unset" }
  | { code: "referee_model_missing" }
  /** The key for `keyRef` is not in this tab's vault. `models` are the ids that read it. */
  | { code: "key_missing"; provider: ModelEntry["provider"]; keyRef: string; modelIds: string[] };

/** Agents and rounds start at the documented defaults. Seats and the referee start empty. */
export function createInitialSetup(): SetupDraft {
  return {
    agentCount: LIMITS.defaultAgents,
    rounds: LIMITS.defaultRounds,
    seatModelIds: Array.from({ length: LIMITS.maxAgents }, () => null),
    referee: "unset",
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(value)));
}

export function withAgentCount(draft: SetupDraft, count: number): SetupDraft {
  return { ...draft, agentCount: clamp(count, LIMITS.minAgents, LIMITS.maxAgents) };
}

export function withRounds(draft: SetupDraft, rounds: number): SetupDraft {
  return { ...draft, rounds: clamp(rounds, LIMITS.minRounds, LIMITS.maxRounds) };
}

export function withSeat(draft: SetupDraft, seat: number, modelId: string | null): SetupDraft {
  return { ...draft, seatModelIds: draft.seatModelIds.map((id, at) => (at === seat ? modelId : id)) };
}

export function withReferee(draft: SetupDraft, referee: RefereeChoice): SetupDraft {
  return { ...draft, referee };
}

/** "Assign one model to every seat" (§5.3): the first seat's model, or `fallbackId` when it is empty. */
export function assignSameModel(draft: SetupDraft, fallbackId?: string): SetupDraft {
  const model = draft.seatModelIds[0] ?? fallbackId ?? null;
  if (model === null) return draft;
  return { ...draft, seatModelIds: draft.seatModelIds.map(() => model) };
}

/** "Spread the models over the seats" (§5.3): the library in order, round and round. */
export function distributeModels(draft: SetupDraft, models: readonly Pick<ModelEntry, "id">[]): SetupDraft {
  if (models.length === 0) return draft;
  return { ...draft, seatModelIds: draft.seatModelIds.map((_, index) => models[index % models.length]!.id) };
}

export function clearSeats(draft: SetupDraft): SetupDraft {
  return { ...draft, seatModelIds: draft.seatModelIds.map(() => null) };
}

export interface ValidateOptions {
  /** The question as typed. Blank blocks the start. */
  question: string;
  models: readonly ModelEntry[];
  /** Whether the vault holds a key under this slot. */
  hasKey: (keyRef: string) => boolean;
}

/** Everything that blocks a start. An empty list means the session may begin. */
export function validateSetup(draft: SetupDraft, options: ValidateOptions): SetupIssue[] {
  const byId = new Map(options.models.map((model) => [model.id, model]));
  const issues: SetupIssue[] = [];
  if (options.question.trim() === "") issues.push({ code: "question_empty" });
  const used: ModelEntry[] = [];
  for (const [seat, id] of draft.seatModelIds.slice(0, draft.agentCount).entries()) {
    if (id === null) {
      issues.push({ code: "seat_empty", seat });
      continue;
    }
    const model = byId.get(id);
    if (model) used.push(model);
    else issues.push({ code: "seat_model_missing", seat });
  }
  if (draft.referee === "unset") {
    issues.push({ code: "referee_unset" });
  } else if (draft.referee !== "none") {
    const model = byId.get(draft.referee);
    if (model) used.push(model);
    else issues.push({ code: "referee_model_missing" });
  }
  // One issue per key slot, however many seats read it.
  const missing = new Map<string, Extract<SetupIssue, { code: "key_missing" }>>();
  for (const model of used) {
    if (effectiveAuth(model.provider, model.auth) === "none" || options.hasKey(model.keyRef)) continue;
    const found = missing.get(model.keyRef);
    if (found) {
      if (!found.modelIds.includes(model.id)) found.modelIds.push(model.id);
    } else {
      missing.set(model.keyRef, { code: "key_missing", provider: model.provider, keyRef: model.keyRef, modelIds: [model.id] });
    }
  }
  return [...issues, ...missing.values()];
}

/** The question field holds at most this many characters; its counter shows past 80% of it. */
export const QUESTION_MAX_CHARS = 4000;

export const REFEREE_PROFILE_ID = "referee";

export function seatProfileId(seat: number): string {
  return `seat-${seat + 1}`;
}

/**
 * The council engine keeps its own two-language setting (`defaults.lang` of the saved config and of
 * what goes to a provider). The interface has ten languages; every one but Turkish maps to `en`.
 */
export function engineLang(locale: Locale): "en" | "tr" {
  return locale === "tr" ? "tr" : "en";
}

export interface SaveOptions {
  lang: "en" | "tr";
  theme: "light" | "dark";
}

/**
 * The draft as an `agent-council/config@1` config: a snapshot of the library entries, so editing or
 * deleting a model later leaves a past session alone. Throws if the draft is not startable.
 */
export function draftToConfig(
  draft: SetupDraft,
  models: readonly ModelEntry[],
  options: SaveOptions,
): CouncilProfileConfig {
  const byId = new Map(models.map((model) => [model.id, model]));
  const profiles: CouncilProfile[] = [];
  for (const [seat, id] of draft.seatModelIds.slice(0, draft.agentCount).entries()) {
    if (id === null) throw new Error(`seat ${seat + 1} has no model`);
    const model = byId.get(id);
    if (!model) throw new Error(`seat ${seat + 1} uses a model that is not in the library`);
    profiles.push(toProfile(model, seatProfileId(seat)));
  }
  if (draft.referee === "unset") throw new Error("choose a referee model, or no referee");
  if (draft.referee !== "none") {
    const model = byId.get(draft.referee);
    if (!model) throw new Error("the referee uses a model that is not in the library");
    profiles.push(toProfile(model, REFEREE_PROFILE_ID));
  }
  const parsed = parseConfig({
    version: CONFIG_VERSION,
    profiles,
    defaults: {
      seats: profiles.slice(0, draft.agentCount).map((profile) => profile.id),
      rounds: draft.rounds,
      lang: options.lang,
    },
    referee: {
      profileId: draft.referee === "none" ? null : REFEREE_PROFILE_ID,
      summarizeOverChars: LIMITS.summarizeOverChars,
    },
    ui: { theme: options.theme },
  });
  if (!parsed.ok) throw new Error(parsed.issues.join("; "));
  return parsed.config;
}

/** What the composer keeps between visits (`settings.composer`). No question, no key. */
export function toComposerRecord(draft: SetupDraft): ComposerRecord {
  return {
    version: 1,
    agentCount: draft.agentCount,
    rounds: draft.rounds,
    seatModelIds: draft.seatModelIds.slice(0, LIMITS.maxAgents),
    referee: draft.referee,
  };
}

/** A stored composer record back into a draft. Short seat lists are padded with empty seats. */
export function fromComposerRecord(record: ComposerRecord): SetupDraft {
  const base = createInitialSetup();
  return {
    agentCount: record.agentCount,
    rounds: record.rounds,
    seatModelIds: base.seatModelIds.map((_, index) => record.seatModelIds[index] ?? null),
    referee: record.referee,
  };
}

/** Protocol calls only: N answers or revisions plus N scoring calls per round (`2·N·R`). */
export function estimateCalls(agentCount: number, rounds: number): number {
  return 2 * agentCount * rounds;
}

/** The same model is in more than two of the seats in use (§5.3): a quiet note, never a block. */
export function repeatedModel(draft: SetupDraft): boolean {
  const counts = new Map<string, number>();
  for (const id of draft.seatModelIds.slice(0, draft.agentCount)) {
    if (id !== null) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return [...counts.values()].some((count) => count > 2);
}
