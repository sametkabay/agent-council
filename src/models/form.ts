import {
  isAllowedBaseUrl,
  isForbiddenHeaderName,
  isLoopbackBaseUrl,
  MAX_EXTRA_HEADERS,
  type AuthMode,
  type ProviderId,
} from "@/core/config";
import { effectiveAuth, PROVIDERS, type ConnectionTarget } from "@/providers-http";
import type { KeyVault } from "@/vault/keyVault";
import { parseModelDraft, type ModelDraft, type ModelEntry } from "./types.ts";

/**
 * The state of the add/edit form and the rules that turn it into a model. The component holds the
 * values; this file decides what is valid, what changed and what a test call is built from.
 */

export interface HeaderRow {
  name: string;
  value: string;
}

export interface FormValues {
  provider: ProviderId;
  label: string;
  model: string;
  /** Typed text. A preset shows its own URL here, read only. */
  baseUrl: string;
  /** A custom endpoint's choice. A preset's auth is fixed. */
  auth: AuthMode;
  /** A key typed now. Empty means "leave the saved key". */
  apiKey: string;
  remember: boolean;
  /** The saved-key row was replaced by the key field. */
  replaceKey: boolean;
  headers: HeaderRow[];
}

/** Where a form starts from: a model being edited, a model being copied, or nothing. */
export interface FormSource {
  entry?: ModelEntry | undefined;
  from?: ModelEntry | undefined;
}

/** `https://x/v1///` → `https://x/v1`. */
export function normalizeBaseInput(raw: string): string {
  return raw.trim().replace(/\/+$/, "");
}

const sameBase = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** The vault slot a new or edited model's key is read from before it is saved, or `null` when there is none yet. */
export function savedKeyRef(provider: ProviderId, source: FormSource): string | null {
  if (source.entry) return source.entry.keyRef;
  if (provider !== "custom") return provider;
  return source.from?.keyRef ?? null;
}

export function authOf(values: Pick<FormValues, "provider" | "auth">): AuthMode {
  return effectiveAuth(values.provider, PROVIDERS[values.provider].custom ? values.auth : undefined);
}

/** A key is on hand for this model: it is saved already and the endpoint wants one. */
export function hasSavedKey(values: Pick<FormValues, "provider" | "auth">, source: FormSource, vault: KeyVault): boolean {
  const ref = savedKeyRef(values.provider, source);
  return ref !== null && authOf(values) !== "none" && vault.has(ref);
}

export function initialValues(provider: ProviderId, source: FormSource, vault: KeyVault): FormValues {
  const info = PROVIDERS[provider];
  const base: FormValues = {
    provider,
    label: "",
    model: "",
    baseUrl: info.custom ? "" : info.baseUrl,
    auth: info.custom ? "bearer" : info.auth,
    apiKey: "",
    remember: false,
    replaceKey: false,
    headers: [],
  };
  const model = source.entry ?? source.from;
  if (!model) return base;
  const ref = savedKeyRef(provider, source);
  const names = model.headerNames ?? [];
  const held = names.length > 0 ? vault.getHeaders(model.keyRef, names) : {};
  const next: FormValues = {
    ...base,
    baseUrl: model.baseUrl ?? base.baseUrl,
    auth: model.auth ?? base.auth,
    remember: ref !== null && vault.isRemembered(ref),
    headers: names.map((name) => ({ name, value: held[name] ?? "" })),
  };
  // A copy starts blank: its owner picks the model id, which names it.
  return source.entry ? { ...next, label: source.entry.label, model: source.entry.model } : next;
}

/** The name follows the model id until the user writes a name of their own. */
export function withModel(values: FormValues, model: string): FormValues {
  const following = values.label === "" || values.label === values.model;
  return { ...values, model, label: following ? model : values.label };
}

export type FormIssueCode =
  | "model_required"
  | "model_long"
  | "label_long"
  | "base_required"
  | "base_invalid"
  | "base_local_only"
  | "key_required"
  | "header_name"
  | "header_forbidden"
  | "header_duplicate"
  | "header_limit";

export interface FormIssues {
  label?: FormIssueCode;
  model?: FormIssueCode;
  baseUrl?: FormIssueCode;
  apiKey?: FormIssueCode;
  /** By row index. */
  headers: Record<number, FormIssueCode>;
  /** Too many headers: shown once, under the list. */
  headerLimit?: FormIssueCode;
}

const HEADER_TOKEN = /^[!#$%&'*+.^_`|~0-9A-Za-z-]{1,100}$/;

/** What is wrong with the form now. An empty result means it can be saved. */
export function validateForm(values: FormValues, saved: boolean): FormIssues {
  const issues: FormIssues = { headers: {} };
  const info = PROVIDERS[values.provider];
  if (values.label.trim().length > 80) issues.label = "label_long";
  const model = values.model.trim();
  if (model === "") issues.model = "model_required";
  else if (model.length > 200) issues.model = "model_long";

  if (info.custom || values.provider === "ollama") {
    const base = normalizeBaseInput(values.baseUrl);
    if (base === "") issues.baseUrl = "base_required";
    else if (!isAllowedBaseUrl(base)) issues.baseUrl = "base_invalid";
    else if (values.provider === "ollama" && !isLoopbackBaseUrl(base)) issues.baseUrl = "base_local_only";
  }

  if (authOf(values) !== "none" && !saved && values.apiKey.trim() === "") issues.apiKey = "key_required";

  if (info.custom) {
    const seen = new Set<string>();
    const rows = values.headers.filter((row) => row.name.trim() !== "" || row.value.trim() !== "");
    values.headers.forEach((row, index) => {
      const name = row.name.trim();
      if (name === "" && row.value.trim() === "") return;
      if (!HEADER_TOKEN.test(name)) issues.headers[index] = "header_name";
      else if (isForbiddenHeaderName(name)) issues.headers[index] = "header_forbidden";
      else if (seen.has(name.toLowerCase())) issues.headers[index] = "header_duplicate";
      seen.add(name.toLowerCase());
    });
    if (rows.length > MAX_EXTRA_HEADERS) issues.headerLimit = "header_limit";
  }
  return issues;
}

export function hasIssues(issues: FormIssues): boolean {
  return (
    issues.label !== undefined ||
    issues.model !== undefined ||
    issues.baseUrl !== undefined ||
    issues.apiKey !== undefined ||
    issues.headerLimit !== undefined ||
    Object.keys(issues.headers).length > 0
  );
}

/** A URL ending in the request path instead of the root: it works for nobody, so the form says so. */
export function looksLikeEndpointPath(base: string): boolean {
  return /\/(chat\/)?completions$/i.test(normalizeBaseInput(base));
}

/** The model the form describes, or `null` while it is invalid. */
export function formToDraft(values: FormValues): ModelDraft | null {
  const info = PROVIDERS[values.provider];
  const model = values.model.trim();
  const base = normalizeBaseInput(values.baseUrl);
  const names = values.headers.map((row) => row.name.trim()).filter((name) => name !== "");
  const parsed = parseModelDraft({
    label: values.label.trim() === "" ? model : values.label.trim(),
    provider: values.provider,
    model,
    ...(info.custom || (values.provider === "ollama" && !sameBase(base, info.baseUrl)) ? { baseUrl: base } : {}),
    ...(info.custom ? { auth: values.auth } : {}),
    ...(info.custom && names.length > 0 ? { headerNames: names } : {}),
  });
  return parsed.ok ? parsed.value : null;
}

/** Header values by name for a custom endpoint, blank values left out. */
export function headerValuesOf(values: FormValues): Record<string, string> {
  const out: Record<string, string> = {};
  if (!PROVIDERS[values.provider].custom) return out;
  for (const row of values.headers) {
    const name = row.name.trim();
    if (name !== "" && row.value.trim() !== "") out[name] = row.value.trim();
  }
  return out;
}

/** What a model-list or test call needs, from the form as it stands. Nothing is read from a saved model but its key. */
export function formTarget(values: FormValues, source: FormSource, vault: KeyVault): ConnectionTarget {
  const info = PROVIDERS[values.provider];
  const base = normalizeBaseInput(values.baseUrl);
  const ref = savedKeyRef(values.provider, source);
  const typed = values.apiKey.trim();
  const apiKey = authOf(values) === "none" ? null : typed !== "" ? typed : ref ? vault.get(ref) : null;
  return {
    provider: values.provider,
    baseUrl: (info.custom || values.provider === "ollama") && base !== "" ? base : undefined,
    auth: info.custom ? values.auth : undefined,
    apiKey,
    headers: headerValuesOf(values),
  };
}

/** Whether leaving the form would lose something. */
export function isDirty(initial: FormValues, current: FormValues): boolean {
  const flat = (values: FormValues) =>
    JSON.stringify({
      ...values,
      baseUrl: normalizeBaseInput(values.baseUrl),
      label: values.label.trim(),
      model: values.model.trim(),
      apiKey: values.apiKey.trim() === "" ? "" : "typed",
      headers: values.headers.filter((row) => row.name.trim() !== "" || row.value.trim() !== ""),
    });
  return flat(initial) !== flat(current);
}

/**
 * The fields that decide whether an earlier test still describes this model. Changing one of
 * them clears the result in the form, so a model is never saved with a test of something else.
 */
export function testFingerprint(values: FormValues): string {
  return JSON.stringify([
    values.provider,
    values.model.trim(),
    normalizeBaseInput(values.baseUrl),
    authOf(values),
    values.apiKey.trim(),
    values.replaceKey,
    values.headers.map((row) => [row.name.trim().toLowerCase(), row.value]),
  ]);
}
