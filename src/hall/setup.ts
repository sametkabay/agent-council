import {
  CONFIG_VERSION,
  parseConfig,
  type CouncilProfile,
  type CouncilProfileConfig,
  type ProviderId,
} from "@/core/config";
import { LIMITS } from "@/core/types";

/** The referee is a required, explicit choice: there is no default and no suggestion. */
export type RefereeChoice =
  | { mode: "unset" }
  | { mode: "none" }
  | { mode: "model"; provider: ProviderId | ""; model: string };

export interface SeatDraft {
  provider: ProviderId | "";
  model: string;
}

export interface SetupDraft {
  agentCount: number;
  rounds: number;
  /** Always `LIMITS.maxAgents` slots, so changing the agent count keeps what was typed. */
  seats: SeatDraft[];
  referee: RefereeChoice;
}

export type SetupIssue =
  | { code: "referee_unset" }
  | { code: "referee_provider" }
  | { code: "referee_model" }
  | { code: "seat_provider"; seat: number }
  | { code: "seat_model"; seat: number }
  | { code: "key_missing"; provider: ProviderId };

/** Agents and rounds start at the documented defaults. Providers, models and the referee start empty. */
export function createInitialSetup(): SetupDraft {
  return {
    agentCount: LIMITS.defaultAgents,
    rounds: LIMITS.defaultRounds,
    seats: Array.from({ length: LIMITS.maxAgents }, () => ({ provider: "", model: "" })),
    referee: { mode: "unset" },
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

/** Everything that blocks a start. An empty list means the session may begin. */
export function validateSetup(
  draft: SetupDraft,
  hasKey: (provider: ProviderId) => boolean,
): SetupIssue[] {
  const issues: SetupIssue[] = [];
  const providers = new Set<ProviderId>();
  for (const [seat, item] of draft.seats.slice(0, draft.agentCount).entries()) {
    if (item.provider === "") issues.push({ code: "seat_provider", seat });
    else providers.add(item.provider);
    if (item.model.trim() === "") issues.push({ code: "seat_model", seat });
  }
  const referee = draft.referee;
  if (referee.mode === "unset") {
    issues.push({ code: "referee_unset" });
  } else if (referee.mode === "model") {
    if (referee.provider === "") issues.push({ code: "referee_provider" });
    else providers.add(referee.provider);
    if (referee.model.trim() === "") issues.push({ code: "referee_model" });
  }
  for (const provider of providers) {
    if (!hasKey(provider)) issues.push({ code: "key_missing", provider });
  }
  return issues;
}

export const REFEREE_PROFILE_ID = "referee";

export function seatProfileId(seat: number): string {
  return `seat-${seat + 1}`;
}

export interface SaveOptions {
  lang: "en" | "tr";
  theme: "light" | "dark";
}

/** The draft as an `agent-council/config@1` config. Throws if the draft is not startable. */
export function draftToConfig(draft: SetupDraft, options: SaveOptions): CouncilProfileConfig {
  const profiles: CouncilProfile[] = [];
  for (const [seat, item] of draft.seats.slice(0, draft.agentCount).entries()) {
    if (item.provider === "") throw new Error(`seat ${seat + 1} has no provider`);
    profiles.push({
      id: seatProfileId(seat),
      kind: "http",
      provider: item.provider,
      model: item.model.trim(),
    });
  }
  const referee = draft.referee;
  if (referee.mode === "unset") throw new Error("choose a referee model, or no referee");
  if (referee.mode === "model") {
    if (referee.provider === "") throw new Error("the referee has no provider");
    profiles.push({
      id: REFEREE_PROFILE_ID,
      kind: "http",
      provider: referee.provider,
      model: referee.model.trim(),
    });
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
      profileId: referee.mode === "model" ? REFEREE_PROFILE_ID : null,
      summarizeOverChars: LIMITS.summarizeOverChars,
    },
    ui: { theme: options.theme },
  });
  if (!parsed.ok) throw new Error(parsed.issues.join("; "));
  return parsed.config;
}

/** A saved config back into the form. The referee choice returns exactly as the user made it. */
export function configToDraft(config: CouncilProfileConfig): SetupDraft {
  const draft = createInitialSetup();
  const byId = new Map(config.profiles.map((profile) => [profile.id, profile]));
  for (const [seat, id] of config.defaults.seats.entries()) {
    const profile = byId.get(id);
    if (profile) draft.seats[seat] = { provider: profile.provider, model: profile.model };
  }
  const refereeId = config.referee.profileId;
  const referee = refereeId === null ? undefined : byId.get(refereeId);
  return {
    ...draft,
    agentCount: config.defaults.seats.length,
    rounds: config.defaults.rounds,
    referee: referee
      ? { mode: "model", provider: referee.provider, model: referee.model }
      : { mode: "none" },
  };
}

/** Protocol calls only: N answers or revisions plus N scoring calls per round (`2·N·R`). */
export function estimateCalls(agentCount: number, rounds: number): number {
  return 2 * agentCount * rounds;
}
