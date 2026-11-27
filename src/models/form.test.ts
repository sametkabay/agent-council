import { describe, expect, it } from "vitest";
import { MAX_EXTRA_HEADERS } from "@/core/config";
import { memoryStorage } from "@/testing/memoryStorage";
import { KeyVault } from "@/vault/keyVault";
import {
  authOf,
  formTarget,
  formToDraft,
  hasIssues,
  hasSavedKey,
  headerValuesOf,
  initialValues,
  isDirty,
  looksLikeEndpointPath,
  normalizeBaseInput,
  savedKeyRef,
  testFingerprint,
  validateForm,
  withModel,
  type FormValues,
} from "./form.ts";
import { createModelEntry } from "./types.ts";

const KEY = "opaque-form-key-62e1d0c8";
const HEADER = "opaque-form-header-19af83b0";
const vault = () => new KeyVault(memoryStorage(), memoryStorage());
const fresh = (provider: FormValues["provider"], over: Partial<FormValues> = {}): FormValues => ({
  ...initialValues(provider, {}, vault()),
  ...over,
});

describe("initialValues", () => {
  it("starts empty: a preset shows its own URL and auth, a custom endpoint asks for both", () => {
    expect(initialValues("openai", {}, vault())).toMatchObject({ provider: "openai", label: "", model: "", baseUrl: "https://api.openai.com/v1", auth: "bearer", replaceKey: false, headers: [] });
    expect(initialValues("anthropic", {}, vault()).auth).toBe("x-api-key");
    expect(initialValues("ollama", {}, vault())).toMatchObject({ baseUrl: "http://localhost:11434/v1", auth: "none" });
    expect(initialValues("custom", {}, vault())).toMatchObject({ baseUrl: "", auth: "bearer" });
  });

  it("an edit starts from the model, with its saved header values and remember state", () => {
    const v = vault();
    const entry = createModelEntry(
      { label: "Gateway", provider: "custom", model: "llama", baseUrl: "https://gw.example/v1", auth: "x-api-key", headerNames: ["X-Tenant"] },
      { now: 1, id: "m-gw" },
    );
    v.set(entry.keyRef, KEY, true);
    v.setHeaders(entry.keyRef, { "X-Tenant": HEADER }, true);
    expect(initialValues("custom", { entry }, v)).toMatchObject({
      label: "Gateway",
      model: "llama",
      baseUrl: "https://gw.example/v1",
      auth: "x-api-key",
      remember: true,
      apiKey: "",
      headers: [{ name: "X-Tenant", value: HEADER }],
    });
  });

  it("a copy keeps the endpoint and headers but leaves the model id and name to the user", () => {
    const from = createModelEntry({ label: "Gateway", provider: "custom", model: "llama", baseUrl: "https://gw.example/v1", auth: "none", headerNames: ["X-A"] }, { now: 1, id: "m-gw" });
    const values = initialValues("custom", { from }, vault());
    expect(values).toMatchObject({ label: "", model: "", baseUrl: "https://gw.example/v1", auth: "none", headers: [{ name: "X-A", value: "" }] });
    // An edit of a preset model that has no headers or custom URL reads as a plain preset form.
    const gpt = createModelEntry({ label: "GPT", provider: "openai", model: "gpt-x" }, { now: 2 });
    expect(initialValues("openai", { entry: gpt }, vault())).toMatchObject({ label: "GPT", model: "gpt-x", baseUrl: "https://api.openai.com/v1", headers: [] });
  });
});

describe("saved key", () => {
  it("a preset reads the provider's slot, a custom endpoint its own, a copy its source's", () => {
    const gw = createModelEntry({ label: "G", provider: "custom", model: "m", baseUrl: "https://gw.example/v1" }, { now: 1, id: "m-gw" });
    expect(savedKeyRef("openai", {})).toBe("openai");
    expect(savedKeyRef("custom", {})).toBeNull();
    expect(savedKeyRef("custom", { from: gw })).toBe("custom:m-gw");
    expect(savedKeyRef("custom", { entry: gw })).toBe("custom:m-gw");
  });

  it("is on hand only when the slot has a key and the endpoint wants one", () => {
    const v = vault();
    const values = fresh("openai");
    expect(hasSavedKey(values, {}, v)).toBe(false);
    v.set("openai", KEY, false);
    expect(hasSavedKey(values, {}, v)).toBe(true);
    expect(hasSavedKey(fresh("ollama"), {}, v)).toBe(false);
    expect(hasSavedKey(fresh("custom"), {}, v)).toBe(false);
    const gw = createModelEntry({ label: "G", provider: "custom", model: "m", baseUrl: "https://gw.example/v1" }, { now: 1, id: "m-gw" });
    v.set(gw.keyRef, KEY, false);
    expect(hasSavedKey(fresh("custom", { auth: "bearer" }), { from: gw }, v)).toBe(true);
    expect(hasSavedKey(fresh("custom", { auth: "none" }), { from: gw }, v)).toBe(false);
  });

  it("authOf: a preset's is fixed, a custom endpoint's is its own", () => {
    expect(authOf({ provider: "openai", auth: "none" })).toBe("bearer");
    expect(authOf({ provider: "custom", auth: "none" })).toBe("none");
    expect(authOf({ provider: "anthropic", auth: "bearer" })).toBe("x-api-key");
  });
});

describe("withModel", () => {
  it("the name follows the model id until the user writes a name of their own", () => {
    let values = fresh("openai");
    values = withModel(values, "gpt-4");
    expect(values).toMatchObject({ model: "gpt-4", label: "gpt-4" });
    values = withModel(values, "gpt-4.1");
    expect(values.label).toBe("gpt-4.1");
    values = withModel({ ...values, label: "My GPT" }, "gpt-5");
    expect(values).toMatchObject({ model: "gpt-5", label: "My GPT" });
  });
});

describe("validateForm", () => {
  it("a valid preset form has no issue; without a key it is asked for one unless a saved key is used", () => {
    const ok = fresh("openai", { model: "gpt-x", apiKey: KEY });
    expect(hasIssues(validateForm(ok, false))).toBe(false);
    expect(validateForm({ ...ok, apiKey: "" }, false).apiKey).toBe("key_required");
    expect(hasIssues(validateForm({ ...ok, apiKey: "" }, true))).toBe(false);
    expect(hasIssues(validateForm(fresh("ollama", { model: "llama" }), false))).toBe(false);
  });

  it("model and name lengths", () => {
    const values = fresh("ollama");
    expect(validateForm(values, true).model).toBe("model_required");
    expect(validateForm({ ...values, model: "x".repeat(201) }, true).model).toBe("model_long");
    expect(validateForm({ ...values, model: "ok", label: "x".repeat(81) }, true).label).toBe("label_long");
  });

  it("base URL: required, https or localhost only, Ollama on this machine, trailing slash tolerated", () => {
    const custom = fresh("custom", { model: "m", auth: "none" });
    expect(validateForm(custom, true).baseUrl).toBe("base_required");
    expect(validateForm({ ...custom, baseUrl: "http://example.com/v1" }, true).baseUrl).toBe("base_invalid");
    expect(validateForm({ ...custom, baseUrl: "not a url" }, true).baseUrl).toBe("base_invalid");
    expect(validateForm({ ...custom, baseUrl: "http://localhost:1234/v1/" }, true).baseUrl).toBeUndefined();
    expect(validateForm({ ...custom, baseUrl: "https://gw.example/v1" }, true).baseUrl).toBeUndefined();
    const ollama = fresh("ollama", { model: "m" });
    expect(validateForm({ ...ollama, baseUrl: "https://remote.example/v1" }, true).baseUrl).toBe("base_local_only");
    expect(validateForm({ ...ollama, baseUrl: "http://127.0.0.1:11434/v1" }, true).baseUrl).toBeUndefined();
    expect(validateForm({ ...ollama, baseUrl: "" }, true).baseUrl).toBe("base_required");
  });

  it("extra headers: valid name, not forbidden, not repeated, at most 8; blank rows are ignored", () => {
    const base = fresh("custom", { model: "m", baseUrl: "https://gw.example/v1", auth: "none" });
    const headers = (rows: Array<[string, string]>) => rows.map(([name, value]) => ({ name, value }));
    expect(validateForm({ ...base, headers: headers([["", ""], ["X-A", "v"]]) }, true).headers).toEqual({});
    expect(validateForm({ ...base, headers: headers([["bad name", "v"]]) }, true).headers).toEqual({ 0: "header_name" });
    expect(validateForm({ ...base, headers: headers([["", "orphan value"]]) }, true).headers).toEqual({ 0: "header_name" });
    expect(validateForm({ ...base, headers: headers([["Cookie", "v"]]) }, true).headers).toEqual({ 0: "header_forbidden" });
    expect(validateForm({ ...base, headers: headers([["X-A", "1"], ["x-a", "2"]]) }, true).headers).toEqual({ 1: "header_duplicate" });
    const many = Array.from({ length: MAX_EXTRA_HEADERS + 1 }, (_, i) => ["X-H" + i, "v"] as [string, string]);
    expect(validateForm({ ...base, headers: headers(many) }, true).headerLimit).toBe("header_limit");
    // Headers belong to a custom endpoint only.
    expect(validateForm({ ...fresh("openai", { model: "m" }), headers: headers([["Cookie", "v"]]) }, true).headers).toEqual({});
  });

  it("looks for the request path in a base URL", () => {
    expect(looksLikeEndpointPath("https://gw.example/v1/chat/completions")).toBe(true);
    expect(looksLikeEndpointPath("https://gw.example/v1/completions/")).toBe(true);
    expect(looksLikeEndpointPath("https://gw.example/v1")).toBe(false);
    expect(normalizeBaseInput("  https://gw.example/v1///  ")).toBe("https://gw.example/v1");
  });
});

describe("formToDraft", () => {
  it("a preset has no URL, auth or headers of its own, and an empty name takes the model id", () => {
    const draft = formToDraft(fresh("openai", { model: " gpt-x ", label: "  ", baseUrl: "https://elsewhere.example/v1", headers: [{ name: "X-A", value: "v" }] }));
    expect(draft).toEqual({ label: "gpt-x", provider: "openai", model: "gpt-x" });
  });

  it("Ollama keeps a URL only when it differs from the preset", () => {
    expect(formToDraft(fresh("ollama", { model: "llama" }))).toEqual({ label: "llama", provider: "ollama", model: "llama" });
    expect(formToDraft(fresh("ollama", { model: "llama", baseUrl: "HTTP://LOCALHOST:11434/v1/" }))).toEqual({ label: "llama", provider: "ollama", model: "llama" });
    expect(formToDraft(fresh("ollama", { model: "llama", baseUrl: "http://127.0.0.1:9999/v1/" }))).toMatchObject({ baseUrl: "http://127.0.0.1:9999/v1" });
  });

  it("a custom endpoint carries its URL, auth and header names, never header values", () => {
    const draft = formToDraft(
      fresh("custom", {
        label: "Gateway",
        model: "llama",
        baseUrl: "https://gw.example/v1/",
        auth: "x-api-key",
        headers: [{ name: " X-Tenant ", value: HEADER }, { name: "", value: "" }],
      }),
    );
    expect(draft).toEqual({ label: "Gateway", provider: "custom", model: "llama", baseUrl: "https://gw.example/v1", auth: "x-api-key", headerNames: ["X-Tenant"] });
    expect(JSON.stringify(draft)).not.toContain(HEADER);
  });

  it("is null while the form is invalid", () => {
    expect(formToDraft(fresh("custom", { model: "m", baseUrl: "http://example.com/v1" }))).toBeNull();
    expect(formToDraft(fresh("openai"))).toBeNull();
  });

  it("headerValuesOf gives the values of a custom endpoint by name, blanks left out", () => {
    const values = fresh("custom", { headers: [{ name: "X-A", value: " v " }, { name: "X-B", value: "" }, { name: "", value: "x" }] });
    expect(headerValuesOf(values)).toEqual({ "X-A": "v" });
    expect(headerValuesOf(fresh("openai", { headers: [{ name: "X-A", value: "v" }] }))).toEqual({});
  });
});

describe("formTarget", () => {
  it("builds a call from the form: typed key first, then the saved one, and none when auth is none", () => {
    const v = vault();
    v.set("openai", KEY, false);
    expect(formTarget(fresh("openai", { model: "m" }), {}, v)).toMatchObject({ provider: "openai", apiKey: KEY, baseUrl: undefined, auth: undefined });
    expect(formTarget(fresh("openai", { apiKey: " typed " }), {}, v).apiKey).toBe("typed");
    const noKey = formTarget(fresh("custom", { baseUrl: "http://localhost:1234/v1/", auth: "none", apiKey: "ignored" }), {}, v);
    expect(noKey).toMatchObject({ provider: "custom", baseUrl: "http://localhost:1234/v1", auth: "none", apiKey: null });
    expect(formTarget(fresh("anthropic"), {}, vault()).apiKey).toBeNull();
    expect(formTarget(fresh("custom", { baseUrl: "https://gw.example/v1", headers: [{ name: "X-A", value: "v" }] }), {}, vault())).toMatchObject({ headers: { "X-A": "v" } });
    expect(formTarget(fresh("ollama"), {}, v).baseUrl).toBe("http://localhost:11434/v1");
    expect(formTarget(fresh("custom", { baseUrl: "" }), {}, v).baseUrl).toBeUndefined();
  });
});

describe("isDirty and testFingerprint", () => {
  it("a form is dirty once something differs; a typed key counts, blank header rows and spacing do not", () => {
    const initial = fresh("openai");
    expect(isDirty(initial, initial)).toBe(false);
    expect(isDirty(initial, { ...initial, model: "  " })).toBe(false);
    expect(isDirty(initial, { ...initial, headers: [{ name: "", value: "" }] })).toBe(false);
    expect(isDirty(initial, { ...initial, model: "gpt-x" })).toBe(true);
    expect(isDirty(initial, { ...initial, apiKey: KEY })).toBe(true);
    expect(isDirty(initial, { ...initial, apiKey: "  " })).toBe(false);
    expect(isDirty(initial, { ...initial, remember: true })).toBe(true);
  });

  it("a test answers only for the fields it ran with", () => {
    const values = fresh("custom", { model: "m", baseUrl: "https://gw.example/v1", apiKey: KEY });
    const same = testFingerprint({ ...values, label: "Another name" });
    expect(same).toBe(testFingerprint(values));
    expect(testFingerprint({ ...values, model: "n" })).not.toBe(same);
    expect(testFingerprint({ ...values, baseUrl: "https://other.example/v1" })).not.toBe(same);
    expect(testFingerprint({ ...values, auth: "none" })).not.toBe(same);
    expect(testFingerprint({ ...values, apiKey: "other" })).not.toBe(same);
    expect(testFingerprint({ ...values, headers: [{ name: "X-A", value: "v" }] })).not.toBe(same);
    expect(testFingerprint({ ...values, baseUrl: "https://gw.example/v1/" })).toBe(same);
  });
});
