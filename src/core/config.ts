import * as v from "valibot";
import { redactText, SECRET_KEY } from "./redact.ts";
import type { CouncilConfig } from "./types.ts";
import { LIMITS } from "./types.ts";

export const CONFIG_VERSION = 1;

/**
 * Providers the browser can call directly (BYOK). Provider differences live in `providers-http`.
 * `custom` is any OpenAI-compatible endpoint the user names; the rest are presets.
 */
export const PROVIDER_IDS = [
  "openai",
  "anthropic",
  "openrouter",
  "gemini",
  "groq",
  "mistral",
  "deepseek",
  "xai",
  "ollama",
  "custom",
] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];

/** How an OpenAI-compatible endpoint wants its key. Anthropic and Gemini keep their own headers. */
export const AUTH_MODES = ["bearer", "x-api-key", "none"] as const;
export type AuthMode = (typeof AUTH_MODES)[number];

export const BASE_URL_MAX = 2048;
/** At most this many extra header names per model. Their values live in the vault, never here. */
export const MAX_EXTRA_HEADERS = 8;
const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(["localhost", "127.0.0.1", "[::1]"]);
const FORBIDDEN_HEADER_NAMES: ReadonlySet<string> = new Set(["host", "content-length", "cookie"]);
const HEADER_NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]{1,100}$/;

/**
 * A base URL the app may call: `https://`, or plain `http://` only for this machine. No
 * credentials, query or fragment: those are the places a key would hide in a URL.
 */
export function isAllowedBaseUrl(raw: string): boolean {
  if (raw.length > BASE_URL_MAX || raw !== raw.trim()) return false;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.username !== "" || url.password !== "" || url.search !== "" || url.hash !== "") return false;
  if (url.protocol === "https:") return url.hostname !== "";
  return url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname);
}

/** `http(s)://` on this machine only: localhost, 127.0.0.1 or [::1]. */
export function isLoopbackBaseUrl(raw: string): boolean {
  if (!isAllowedBaseUrl(raw)) return false;
  return LOOPBACK_HOSTS.has(new URL(raw).hostname);
}

/**
 * Each preset's own endpoint. A preset's key sits in a vault slot named for the provider, so the
 * preset decides where that key may go. `providers-http` reads its URLs from here.
 */
export const PRESET_BASE_URLS: Readonly<Record<Exclude<ProviderId, "custom">, string>> = {
  openai: "https://api.openai.com/v1",
  anthropic: "https://api.anthropic.com",
  openrouter: "https://openrouter.ai/api/v1",
  gemini: "https://generativelanguage.googleapis.com/v1beta",
  groq: "https://api.groq.com/openai/v1",
  mistral: "https://api.mistral.ai/v1",
  deepseek: "https://api.deepseek.com/v1",
  xai: "https://api.x.ai/v1",
  ollama: "http://localhost:11434/v1",
};

/** Same address, however it is spelled: scheme and host case, a trailing slash. */
function sameUrl(a: string, b: string): boolean {
  try {
    return new URL(a).href.replace(/\/+$/, "") === new URL(b).href.replace(/\/+$/, "");
  } catch {
    return false;
  }
}

/**
 * Whether a provider may be pointed at `baseUrl`. A row that points a preset elsewhere would send
 * the preset slot's key to a stranger's host, so:
 * - Ollama may name only this machine; a remote or proxied Ollama is a custom endpoint;
 * - every other preset takes exactly its own URL.
 * A custom endpoint names its own URL and has its own slot, so any allowed URL goes.
 */
export function isPresetBaseUrl(provider: ProviderId, baseUrl: string): boolean {
  if (provider === "custom") return isAllowedBaseUrl(baseUrl);
  if (provider === "ollama") return isLoopbackBaseUrl(baseUrl);
  return sameUrl(baseUrl, PRESET_BASE_URLS[provider]);
}

/**
 * Whether `keyRef` is a slot this provider may read: a preset reads only its own slot, a custom
 * endpoint only a `custom:` slot. Otherwise a custom URL could be handed a preset's key.
 */
export function isProviderKeyRef(provider: ProviderId, keyRef: string): boolean {
  if (provider !== "custom") return keyRef === provider;
  return keyRef.startsWith("custom:") && keyRef.length > "custom:".length;
}

export const PRESET_URL_MESSAGE =
  "a preset takes no other base URL (Ollama: this machine only); add a proxy or gateway as a custom endpoint";
export const KEY_REF_MESSAGE = "keyRef does not match the provider";

/** Trims and drops the trailing slashes. `null` when the result is not an allowed base URL. */
export function normalizeBaseUrl(raw: string): string | null {
  const trimmed = raw.trim().replace(/\/+$/, "");
  return isAllowedBaseUrl(trimmed) ? trimmed : null;
}

export function isForbiddenHeaderName(name: string): boolean {
  return FORBIDDEN_HEADER_NAMES.has(name.toLowerCase());
}

const IdSchema = v.pipe(v.string(), v.regex(/^[a-z0-9][a-z0-9_-]{0,39}$/, "bad profile id"));
const TextSchema = v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(200));
export const BaseUrlSchema = v.pipe(
  v.string(),
  v.check(isAllowedBaseUrl, "base URL must be https, or http on localhost"),
);
export const AuthSchema = v.picklist(AUTH_MODES);
/** Names a vault entry. Never holds `#`, so a header slot can never alias a key. */
export const KeyRefSchema = v.pipe(v.string(), v.regex(/^[a-z0-9][a-z0-9:_-]{0,60}$/, "bad key reference"));
export const HeaderNamesSchema = v.pipe(
  v.array(
    v.pipe(
      v.string(),
      v.regex(HEADER_NAME, "bad header name"),
      v.check((name) => !isForbiddenHeaderName(name), "forbidden header name"),
    ),
  ),
  v.maxLength(MAX_EXTRA_HEADERS),
  v.check(
    (names) => new Set(names.map((name) => name.toLowerCase())).size === names.length,
    "duplicate header name",
  ),
);

/**
 * One model profile. There is no default model: `model` has no fallback and may not be empty.
 * `kind: "cli"` is v0.2 (analiz §13) and is rejected here.
 */
const profileFields = v.strictObject({
  id: IdSchema,
  label: v.optional(TextSchema),
  kind: v.literal("http"),
  provider: v.picklist(PROVIDER_IDS),
  model: TextSchema,
  baseUrl: v.optional(BaseUrlSchema),
  /** Only meaningful for OpenAI-compatible providers. Absent means the provider's preset. */
  auth: v.optional(AuthSchema),
  /**
   * Where this profile's key and header values are in the vault. Absent means the provider id,
   * which is what every config before the model library used. It names a slot; it is no secret.
   */
  keyRef: v.optional(KeyRefSchema),
  /** Extra header names. Their values are secrets and live in the vault under `keyRef`. */
  headerNames: v.optional(HeaderNamesSchema),
  persona: v.optional(v.pipe(v.string(), v.maxLength(500))),
  color: v.optional(v.pipe(v.string(), v.regex(/^#[0-9a-fA-F]{6}$/))),
  glyph: v.optional(v.pipe(v.string(), v.maxLength(4))),
  timeoutSec: v.optional(v.pipe(v.number(), v.integer(), v.minValue(5), v.maxValue(600))),
});

/**
 * A profile as configs before AGE-57 allowed it: a preset could still name any URL or slot. Only
 * the one-time migration reads this, and it turns such a profile away on its own.
 */
const LegacyProfileSchema = v.pipe(
  profileFields,
  v.check((profile) => profile.provider !== "custom" || profile.baseUrl !== undefined, "a custom endpoint needs a base URL"),
  v.check((profile) => profile.provider === "custom" || profile.auth === undefined, "only a custom endpoint sets auth"),
);

/** One model profile: a preset keeps its own URL and its own key slot (AGE-57). */
export const ProfileSchema = v.pipe(
  LegacyProfileSchema,
  v.check((profile) => profile.baseUrl === undefined || isPresetBaseUrl(profile.provider, profile.baseUrl), PRESET_URL_MESSAGE),
  v.check((profile) => profile.keyRef === undefined || isProviderKeyRef(profile.provider, profile.keyRef), KEY_REF_MESSAGE),
);

const configSchema = <TProfile extends typeof LegacyProfileSchema | typeof ProfileSchema>(profile: TProfile) => v.strictObject({
  version: v.literal(CONFIG_VERSION),
  profiles: v.pipe(v.array(profile), v.minLength(1), v.maxLength(LIMITS.maxAgents + 1)),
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

export const ConfigSchema = configSchema(ProfileSchema);
const LegacyConfigSchema = configSchema(LegacyProfileSchema);

export type CouncilProfile = v.InferOutput<typeof ProfileSchema>;
export type CouncilProfileConfig = v.InferOutput<typeof ConfigSchema>;

/** Same key-name list `redactValue` masks. */
const SECRET_FIELD = SECRET_KEY;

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
  return parseWith(ConfigSchema, raw);
}

/**
 * The pre-AGE-57 gate, for the one-time model library migration only: a proxied preset profile
 * does not sink the whole config, and the migration skips that profile itself. Never run a
 * session from this result.
 */
export function parseLegacyConfig(raw: unknown): ConfigResult {
  return parseWith(LegacyConfigSchema, raw);
}

function parseWith(schema: typeof ConfigSchema | typeof LegacyConfigSchema, raw: unknown): ConfigResult {
  const secret = findSecret(raw);
  if (secret) return { ok: false, issues: [secret] };
  const parsed = v.safeParse(schema, raw);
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
