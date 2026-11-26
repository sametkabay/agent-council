import * as v from "valibot";
import { redactText } from "./redact.ts";
import type { CouncilConfig } from "./types.ts";
import { LIMITS } from "./types.ts";

export const CONFIG_VERSION = 1;

/** Providers the browser can call directly (BYOK). Provider differences live in `providers-http`. */
export const PROVIDER_IDS = ["openai", "anthropic", "openrouter", "gemini"] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];

const IdSchema = v.pipe(v.string(), v.regex(/^[a-z0-9][a-z0-9_-]{0,39}$/, "bad profile id"));
const TextSchema = v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(200));

/**
 * One model profile. There is no default model: `model` has no fallback and may not be empty.
 * `kind: "cli"` is v0.2 (analiz §13) and is rejected here.
 */
export const ProfileSchema = v.strictObject({
  id: IdSchema,
  label: v.optional(TextSchema),
  kind: v.literal("http"),
  provider: v.picklist(PROVIDER_IDS),
  model: TextSchema,
  baseUrl: v.optional(v.pipe(v.string(), v.url(), v.startsWith("https://"))),
  persona: v.optional(v.pipe(v.string(), v.maxLength(500))),
  color: v.optional(v.pipe(v.string(), v.regex(/^#[0-9a-fA-F]{6}$/))),
  glyph: v.optional(v.pipe(v.string(), v.maxLength(4))),
  timeoutSec: v.optional(v.pipe(v.number(), v.integer(), v.minValue(5), v.maxValue(600))),
});

export const ConfigSchema = v.strictObject({
  version: v.literal(CONFIG_VERSION),
  profiles: v.pipe(v.array(ProfileSchema), v.minLength(1), v.maxLength(LIMITS.maxAgents + 1)),
  defaults: v.strictObject({
    /** Profile id per seat. The length is the agent count. */
    seats: v.pipe(v.array(IdSchema), v.minLength(LIMITS.minAgents), v.maxLength(LIMITS.maxAgents)),
    rounds: v.pipe(v.number(), v.integer(), v.minValue(LIMITS.minRounds), v.maxValue(LIMITS.maxRounds)),
    lang: v.picklist(["en", "tr"]),
  }),
  limits: v.optional(
    v.strictObject({
      callTimeoutSec: v.pipe(v.number(), v.integer(), v.minValue(5), v.maxValue(600)),
      concurrency: v.strictObject({
        http: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(6)),
      }),
    }),
  ),
  /**
   * Required, no default. `profileId: null` is the explicit "no referee" choice. Anything else
   * names a profile the user picked.
   */
  referee: v.strictObject({
    profileId: v.nullable(IdSchema),
    summarizeOverChars: v.pipe(v.number(), v.integer(), v.minValue(1)),
  }),
  ui: v.optional(v.strictObject({ theme: v.picklist(["light", "dark"]) })),
});

export type CouncilProfile = v.InferOutput<typeof ProfileSchema>;
export type CouncilProfileConfig = v.InferOutput<typeof ConfigSchema>;

const SECRET_FIELD = /^(?:api[-_]?key|apikey|token|secret|password|passwd|authorization|bearer)$/i;

/** Secrets never live in a config (analiz §5.5). Finds a field by name or a value that looks like a key. */
export function findSecret(raw: unknown, path = "config"): string | null {
  if (typeof raw === "string") return redactText(raw) === raw ? null : `${path} looks like a secret`;
  if (Array.isArray(raw)) {
    for (const [index, item] of raw.entries()) {
      const hit = findSecret(item, `${path}[${index}]`);
      if (hit) return hit;
    }
    return null;
  }
  if (raw && typeof raw === "object") {
    for (const [key, item] of Object.entries(raw)) {
      if (SECRET_FIELD.test(key)) return `${path}.${key} is a secret field; keys never go in a config`;
      const hit = findSecret(item, `${path}.${key}`);
      if (hit) return hit;
    }
  }
  return null;
}

export type ConfigResult =
  | { ok: true; config: CouncilProfileConfig }
  | { ok: false; issues: string[] };

function crossChecks(config: CouncilProfileConfig): string[] {
  const issues: string[] = [];
  const ids = new Set<string>();
  for (const profile of config.profiles) {
    if (ids.has(profile.id)) issues.push(`duplicate profile id: ${profile.id}`);
    ids.add(profile.id);
  }
  for (const id of config.defaults.seats) {
    if (!ids.has(id)) issues.push(`seat uses unknown profile: ${id}`);
  }
  const referee = config.referee.profileId;
  if (referee !== null && !ids.has(referee)) issues.push(`referee uses unknown profile: ${referee}`);
  return issues;
}

/** Validates a stored or imported config. A secret is rejected before the schema runs. */
export function parseConfig(raw: unknown): ConfigResult {
  const secret = findSecret(raw);
  if (secret) return { ok: false, issues: [secret] };
  const parsed = v.safeParse(ConfigSchema, raw);
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.issues.map((issue) => {
        const where = v.getDotPath(issue);
        return where ? `${where}: ${issue.message}` : issue.message;
      }),
    };
  }
  const issues = crossChecks(parsed.output);
  return issues.length > 0 ? { ok: false, issues } : { ok: true, config: parsed.output };
}

/** The engine config for one question. The referee choice comes from the saved config only. */
export function toCouncilConfig(
  config: CouncilProfileConfig,
  question: string,
  seed: number,
): CouncilConfig {
  return {
    question,
    agentCount: config.defaults.seats.length,
    rounds: config.defaults.rounds,
    seed,
    hakemProfileId: config.referee.profileId,
    summarizeOverChars: config.referee.summarizeOverChars,
  };
}
