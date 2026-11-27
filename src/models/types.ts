import * as v from "valibot";
import {
  AuthSchema,
  BaseUrlSchema,
  findSecret,
  HeaderNamesSchema,
  isLoopbackBaseUrl,
  PROVIDER_IDS,
  type ProviderId,
} from "@/core/config";
import { CONNECTION_CODES, PROVIDERS } from "@/providers-http";

/** The library holds at most this many models (ui-ux-v2 §4.3.1). */
export const MODEL_LIMIT = 30;

const LABEL_MAX = 80;
const MODEL_ID_MAX = 200;

/** A base URL as typed: trimmed, trailing slashes dropped, then held to the https/localhost rule. */
const ModelBaseUrlSchema = v.pipe(
  v.string(),
  v.transform((raw) => raw.trim().replace(/\/+$/, "")),
  BaseUrlSchema,
);

/**
 * What a user states about a model, and all an export file carries. No key, no header value, no
 * id: those are assigned (or live in the vault) and never travel with the model.
 */
const draftShape = {
  label: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(LABEL_MAX)),
  provider: v.picklist(PROVIDER_IDS),
  model: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(MODEL_ID_MAX)),
  /** Required for `custom`. Empty on a preset means the preset's URL. */
  baseUrl: v.optional(ModelBaseUrlSchema),
  /** Only a custom endpoint chooses its auth. A preset's is fixed. */
  auth: v.optional(AuthSchema),
  /** Names only. The values are secrets and sit in the vault under the entry's `keyRef`. */
  headerNames: v.optional(HeaderNamesSchema),
};

interface DraftLike {
  provider: ProviderId;
  baseUrl?: string | undefined;
  auth?: string | undefined;
  headerNames?: readonly string[] | undefined;
}

/** Same address, however it is spelled: scheme and host case, a trailing slash. */
function sameUrl(a: string, b: string): boolean {
  try {
    return new URL(a).href.replace(/\/+$/, "") === new URL(b).href.replace(/\/+$/, "");
  } catch {
    return false;
  }
}

/**
 * A preset's key sits in a vault slot named for the provider, so the preset decides where that key
 * may go. A row that points a preset elsewhere would send the slot's key to a stranger's host:
 * - a custom endpoint names its own URL (and has its own slot);
 * - Ollama may name only this machine; a remote or proxied Ollama is a custom endpoint;
 * - every other preset has no URL of its own, or exactly its preset URL.
 */
function draftRules(draft: DraftLike): boolean {
  if (draft.provider === "custom") return draft.baseUrl !== undefined;
  if (draft.auth !== undefined) return false;
  if (draft.provider === "ollama") {
    if (draft.headerNames !== undefined && draft.headerNames.length > 0) return false;
    return draft.baseUrl === undefined || isLoopbackBaseUrl(draft.baseUrl);
  }
  return draft.baseUrl === undefined || sameUrl(draft.baseUrl, PROVIDERS[draft.provider].baseUrl);
}

const DRAFT_RULES =
  "a custom endpoint needs a base URL; a preset takes no other URL (Ollama: this machine only), no auth, and Ollama no headers";

export const ModelDraftSchema = v.pipe(v.strictObject(draftShape), v.check((draft) => draftRules(draft), DRAFT_RULES));
export type ModelDraft = v.InferOutput<typeof ModelDraftSchema>;

/** A model id: "m-" and a lower-case ULID. It fits the profile id pattern, so it can name a seat. */
const ModelIdSchema = v.pipe(v.string(), v.regex(/^m-[a-z0-9]{1,37}$/, "bad model id"));

export const LastTestSchema = v.strictObject({
  ok: v.boolean(),
  at: v.pipe(v.number(), v.integer(), v.minValue(0)),
  ms: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0))),
  /** A short code, never provider text. */
  code: v.optional(v.picklist(CONNECTION_CODES)),
});
export type LastTest = v.InferOutput<typeof LastTestSchema>;

/** Where this model's key sits in the vault: the provider id for a preset, its own slot for a custom endpoint. */
export function keyRefFor(provider: ProviderId, id: string): string {
  return provider === "custom" ? `custom:${id}` : provider;
}

export const ModelEntrySchema = v.pipe(
  v.strictObject({
    id: ModelIdSchema,
    ...draftShape,
    keyRef: v.string(),
    createdAt: v.pipe(v.number(), v.integer(), v.minValue(0)),
    updatedAt: v.pipe(v.number(), v.integer(), v.minValue(0)),
    lastTest: v.optional(LastTestSchema),
  }),
  v.check((draft) => draftRules(draft), DRAFT_RULES),
  v.check((entry) => entry.keyRef === keyRefFor(entry.provider, entry.id), "keyRef does not match the provider"),
);
export type ModelEntry = v.InferOutput<typeof ModelEntrySchema>;

export type ParseResult<T> = { ok: true; value: T } | { ok: false; issues: string[] };

function parseWith<T>(schema: v.GenericSchema<unknown, T>, raw: unknown, what: string): ParseResult<T> {
  // A secret is turned away before the schema runs, like `parseConfig` does.
  const secret = findSecret(raw, what);
  if (secret) return { ok: false, issues: [secret] };
  const parsed = v.safeParse(schema, raw);
  if (parsed.success) return { ok: true, value: parsed.output };
  return {
    ok: false,
    issues: parsed.issues.map((issue) => {
      const where = v.getDotPath(issue);
      return where ? `${where}: ${issue.message}` : issue.message;
    }),
  };
}

export function parseModelEntry(raw: unknown): ParseResult<ModelEntry> {
  return parseWith(ModelEntrySchema, raw, "model");
}

export function parseModelDraft(raw: unknown): ParseResult<ModelDraft> {
  return parseWith(ModelDraftSchema, raw, "model");
}

const CROCKFORD = "0123456789abcdefghjkmnpqrstvwxyz";

/** "m-" and a lower-case ULID: sortable by time, 26 characters of Crockford base32. */
export function newModelId(
  now = Date.now(),
  random: () => Uint8Array = () => globalThis.crypto.getRandomValues(new Uint8Array(16)),
): string {
  let time = "";
  let rest = Math.floor(now);
  for (let i = 0; i < 10; i += 1) {
    time = CROCKFORD[rest % 32]! + time;
    rest = Math.floor(rest / 32);
  }
  const bytes = random();
  let tail = "";
  for (const byte of bytes) tail += CROCKFORD[byte % 32]!;
  return `m-${time}${tail}`;
}

export interface CreateOptions {
  now?: number;
  id?: string;
}

/** A stored entry from a draft. Throws when the draft is not valid; the caller has validated it. */
export function createModelEntry(draft: ModelDraft, options: CreateOptions = {}): ModelEntry {
  const now = options.now ?? Date.now();
  const id = options.id ?? newModelId(now);
  const parsed = parseModelEntry({
    id,
    ...draft,
    keyRef: keyRefFor(draft.provider, id),
    createdAt: now,
    updatedAt: now,
  });
  if (!parsed.ok) throw new Error(parsed.issues.join("; "));
  return parsed.value;
}

/** The URL calls go to: the model's own, else its preset's. */
export function effectiveBaseUrl(model: Pick<ModelDraft, "provider" | "baseUrl">): string {
  return (model.baseUrl ?? PROVIDERS[model.provider].baseUrl).replace(/\/+$/, "");
}

/** Two models are the same when provider, endpoint and model id match. Used to dedupe imports. */
export function modelDedupeKey(model: Pick<ModelDraft, "provider" | "baseUrl" | "model">): string {
  let base = effectiveBaseUrl(model);
  try {
    base = new URL(base).href.replace(/\/+$/, "");
  } catch {
    // An unparsable URL cannot be in a valid model; keep the raw text so the key still differs.
  }
  return `${model.provider}|${base}|${model.model.trim()}`;
}

/** What `lastTest` records for a finished test. */
export function toLastTest(
  result: { ok: true; ms: number } | { ok: false; ms: number; code: (typeof CONNECTION_CODES)[number] },
  at: number,
): LastTest {
  return result.ok ? { ok: true, at, ms: result.ms } : { ok: false, at, ms: result.ms, code: result.code };
}
