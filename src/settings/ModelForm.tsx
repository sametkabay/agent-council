import { ArrowLeft, Check, CircleAlert, CircleCheck, Plus, RefreshCw, Trash2, Zap } from "lucide-react";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { MAX_EXTRA_HEADERS, type AuthMode, type ProviderId } from "@/core/config";
import type { Locale, MessageKey } from "@/i18n";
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
  savedKeyRef,
  testFingerprint,
  validateForm,
  withModel,
  type FormIssueCode,
  type FormSource,
  type FormValues,
} from "@/models/form";
import type { SaveModelInput } from "@/models/library";
import { connectionMessage } from "@/models/messages";
import { toLastTest, type ModelEntry } from "@/models/types";
import { fetchModels, PROVIDERS, testConnection, type ConnectionResult } from "@/providers-http";
import { Banner } from "@/ui/Banner.tsx";
import { Button, IconButton } from "@/ui/Button.tsx";
import { Checkbox } from "@/ui/Checkbox.tsx";
import { Combobox } from "@/ui/Combobox.tsx";
import { ErrorSummary, type FieldError } from "@/ui/ErrorSummary.tsx";
import { PasswordField, TextField } from "@/ui/Field.tsx";
import { Segmented } from "@/ui/Segmented.tsx";
import type { KeyVault } from "@/vault/keyVault";
import { ProviderBadge } from "./ProviderGrid.tsx";
import { providerName } from "./providerName.ts";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

type ListState =
  | { state: "idle" }
  | { state: "loading" }
  | { state: "ok"; models: string[]; at: string }
  | { state: "error"; text: string; at: string };

/** Which fields a fetched model list belongs to. A different address or key makes it stale. */
function listFingerprint(values: FormValues): string {
  return JSON.stringify([
    values.provider,
    values.baseUrl.trim().replace(/\/+$/, ""),
    authOf(values),
    values.apiKey.trim(),
    values.replaceKey,
  ]);
}

export type SaveOutcome = "saved" | "cancelled";

export interface ModelFormProps {
  t: T;
  locale: Locale;
  vault: KeyVault;
  provider: ProviderId;
  /** The model being edited. */
  entry?: ModelEntry;
  /** The model being copied: same provider and endpoint, a new model id. */
  from?: ModelEntry;
  /** Open with the key field focused (the "no key" chip leads here). */
  focusKey?: boolean;
  onSave: (input: SaveModelInput) => Promise<SaveOutcome>;
  /** Called when the user backs out (after any "unsaved changes" question). */
  onCancel: () => void;
  /** Step two can go back to the provider cards. */
  onChangeProvider?: () => void;
  onDirty: (dirty: boolean) => void;
}

function Section({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="model-form__section">
      {title ? <h4 className="model-form__section-title">{title}</h4> : null}
      {children}
    </section>
  );
}

/** Step two of adding a model, and the edit form: the same fields, filled or empty. */
export function ModelForm({
  t,
  locale,
  vault,
  provider,
  entry,
  from,
  focusKey,
  onSave,
  onCancel,
  onChangeProvider,
  onDirty,
}: ModelFormProps) {
  const info = PROVIDERS[provider];
  const source: FormSource = useMemo(() => ({ entry, from }), [entry, from]);
  const initial = useMemo(() => initialValues(provider, source, vault), [provider, source, vault]);
  const [values, setValues] = useState<FormValues>(initial);
  const [list, setList] = useState<ListState>({ state: "idle" });
  const [test, setTest] = useState<{
    state: "idle" | "running" | "done";
    result?: ConnectionResult;
    at?: number;
    fingerprint?: string;
  }>({ state: "idle" });
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const summary = useRef<HTMLDivElement>(null);
  const keyField = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);
  const uid = useId();
  const field = (name: string) => `${uid}-${name}`;

  const saved = hasSavedKey(values, source, vault);
  /** The saved key will be sent as it is: it exists and the user has not asked to replace it. */
  const useSaved = saved && !values.replaceKey;
  const issues = validateForm(values, useSaved);
  const dirty = isDirty(initial, values);

  useEffect(() => onDirty(dirty), [dirty, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);
  useEffect(() => () => abort.current?.abort(), []);
  // The form replaces what opened it (a row's "⋯", a provider card), so it takes the focus: the key
  // field when the "no key" chip led here, else the first field.
  const modelFieldId = field("model");
  useEffect(() => {
    if (focusKey && keyField.current) keyField.current.focus();
    else document.getElementById(modelFieldId)?.focus({ preventScroll: true });
  }, [focusKey, modelFieldId]);

  const patch = useCallback((next: Partial<FormValues>) => setValues((current) => ({ ...current, ...next })), []);

  const message = (code: FormIssueCode): string => t(`fi_${code}`, { n: MAX_EXTRA_HEADERS });

  // A fetched list or a test answers for the fields it ran with; change them and it no longer does.
  const listNow =
    list.state === "ok" || list.state === "error"
      ? list.at === listFingerprint(values)
        ? list
        : { state: "idle" as const }
      : list;
  const testNow =
    test.state === "done" && test.fingerprint === testFingerprint(values)
      ? test
      : test.state === "running"
        ? test
        : { state: "idle" as const };

  /** For the list and the test only the address has to be right; the model and the name may still be empty. */
  const addressInvalid = (): boolean => {
    if (!validateForm(values, true).baseUrl) return false;
    setSubmitted(true);
    return true;
  };

  const run = async (kind: "list" | "test") => {
    if (addressInvalid()) return;
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    const target = formTarget(values, source, vault);
    if (kind === "list") {
      setList({ state: "loading" });
      const result = await fetchModels(target, { signal: controller.signal });
      if (controller.signal.aborted) return;
      const at = listFingerprint(values);
      setList(
        result.ok
          ? { state: "ok", models: result.models, at }
          : {
              state: "error",
              text: connectionMessage(result.code, locale),
              at,
            },
      );
      return;
    }
    const model = values.model.trim();
    if (model === "") {
      setSubmitted(true);
      return;
    }
    const fingerprint = testFingerprint(values);
    setTest({ state: "running" });
    const result = await testConnection(target, model, {
      signal: controller.signal,
    });
    if (controller.signal.aborted) return;
    setTest({ state: "done", result, at: Date.now(), fingerprint });
  };

  const submit = async () => {
    setSubmitted(true);
    setSaveError(null);
    const draft = hasIssues(validateForm(values, useSaved)) ? null : formToDraft(values);
    if (!draft) {
      // Bring the summary into view for a screen reader.
      setTimeout(() => summary.current?.focus(), 0);
      return;
    }
    const lastTest =
      testNow.state === "done" && testNow.result && testNow.at !== undefined
        ? toLastTest(testNow.result, testNow.at)
        : entry && testFingerprint(values) === testFingerprint(initial)
          ? entry.lastTest
          : undefined;
    const input: SaveModelInput = {
      draft,
      ...(entry ? { existing: entry } : {}),
      apiKey: values.apiKey,
      remember: values.remember,
      ...(info.custom ? { headerValues: headerValuesOf(values) } : {}),
      ...(info.custom && from ? { copyKeyFrom: from.keyRef } : {}),
      lastTest,
    };
    setSaving(true);
    try {
      await onSave(input);
    } catch (error) {
      setSaveError(
        error instanceof Error && error.name === "ModelLimitError" ? t("mdlLimitReason") : t("mdlSaveFailed"),
      );
    } finally {
      setSaving(false);
    }
  };

  // Everything wrong, as links the summary can offer. Shown after the first try to save.
  const errors: FieldError[] = [];
  if (submitted) {
    if (issues.baseUrl) errors.push({ fieldId: field("base"), message: message(issues.baseUrl) });
    if (issues.apiKey) errors.push({ fieldId: field("key"), message: message(issues.apiKey) });
    if (issues.model) errors.push({ fieldId: field("model"), message: message(issues.model) });
    if (issues.label) errors.push({ fieldId: field("label"), message: message(issues.label) });
    for (const [index, code] of Object.entries(issues.headers))
      errors.push({
        fieldId: field(`h-name-${index}`),
        message: message(code),
      });
    if (issues.headerLimit)
      errors.push({
        fieldId: field("h-add"),
        message: t("fi_header_limit", { n: MAX_EXTRA_HEADERS }),
      });
  }
  const shown = <K extends "model" | "label" | "baseUrl" | "apiKey">(key: K): string | undefined => {
    const code = submitted ? issues[key] : undefined;
    return code ? message(code) : undefined;
  };

  const savedKeyLabel =
    provider === "custom" ? t("mdlKeySavedCustom") : t("mdlKeySaved", { provider: providerName(provider, t) });
  const keyRef = savedKeyRef(provider, source);
  const baseVisible = info.custom || provider === "ollama";
  const listOptions = listNow.state === "ok" ? listNow.models : [];
  const baseTyped = values.baseUrl;

  return (
    <form
      className="model-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <header className="model-form__head">
        {onChangeProvider ? (
          <Button
            variant="ghost"
            size="sm"
            className="model-form__back"
            icon={<ArrowLeft size={16} strokeWidth={1.75} />}
            aria-label={t("mdlChangeProvider")}
            onClick={onChangeProvider}
          >
            {t("mdlProviderBack")}
          </Button>
        ) : null}
        <div className="model-form__head-text">
          <ProviderBadge provider={provider} />
          <h3 className="model-form__title">
            {entry
              ? t("mdlEditTitle", { name: entry.label })
              : t("mdlAddTitle", { provider: providerName(provider, t) })}
          </h3>
        </div>
      </header>

      {errors.length > 0 ? <ErrorSummary ref={summary} title={t("mdlFixTitle")} errors={errors} /> : null}
      {saveError ? <Banner tone="danger">{saveError}</Banner> : null}

      <Section>
        <div className="model-pick">
          <Combobox
            id={field("model")}
            label={t("mdlModel")}
            value={values.model}
            onChange={(model) => setValues((current) => withModel(current, model))}
            options={listOptions}
            mono
            placeholder={t("modelPlaceholder")}
            listLabel={t("mdlModelList")}
            status={
              listNow.state === "loading"
                ? { kind: "loading", text: t("mdlListLoading") }
                : listNow.state === "error"
                  ? {
                      kind: "error",
                      text: t("mdlListFailed", { reason: listNow.text }),
                    }
                  : null
            }
            {...(shown("model") ? { error: shown("model") } : {})}
            hint={info.listsModels ? undefined : t("mdlModelNoList")}
          />
          {info.listsModels ? (
            <Button
              variant="secondary"
              icon={<RefreshCw size={18} strokeWidth={1.75} />}
              loading={listNow.state === "loading"}
              onClick={() => void run("list")}
            >
              {t("mdlFetchModels")}
            </Button>
          ) : null}
        </div>
        {listNow.state === "ok" ? (
          <p className="note" role="status">
            {t("mdlListCount", { n: listNow.models.length })}
          </p>
        ) : null}
        {listNow.state === "error" ? (
          <p className="note note--danger" role="status">
            {t("mdlListFailed", { reason: listNow.text })}
          </p>
        ) : null}
      </Section>

      {baseVisible ? (
        <Section>
          <TextField
            id={field("base")}
            label={t("mdlBaseUrl")}
            value={baseTyped}
            mono
            placeholder={info.custom ? "https://api.example.com/v1" : info.baseUrl}
            autoComplete="off"
            spellCheck={false}
            inputMode="url"
            onChange={(event) => patch({ baseUrl: event.target.value })}
            hint={info.custom ? t("mdlBaseUrlHint") : t("mdlBaseUrlOllamaHint")}
            {...(shown("baseUrl") ? { error: shown("baseUrl") } : {})}
          />
          {looksLikeEndpointPath(baseTyped) ? <Banner tone="warning">{t("mdlBaseUrlPathWarning")}</Banner> : null}
          <p className="note">{t("mdlLocalNote")}</p>
        </Section>
      ) : null}

      {info.custom ? (
        <Section>
          <div className="field">
            <span className="field__label" id={field("auth-label")}>
              {t("mdlAuth")}
            </span>
            <Segmented<AuthMode>
              label={t("mdlAuth")}
              value={values.auth}
              onChange={(auth) => patch({ auth })}
              options={[
                { value: "bearer", label: t("mdlAuthBearer") },
                { value: "x-api-key", label: t("mdlAuthApiKey") },
                { value: "none", label: t("mdlAuthNone") },
              ]}
            />
          </div>
        </Section>
      ) : null}

      {authOf(values) !== "none" ? (
        <Section>
          {saved && !values.replaceKey ? (
            <div className="saved-key" data-testid="saved-key">
              <Check size={18} strokeWidth={1.75} aria-hidden="true" />
              <span>{from && !entry && info.custom ? t("mdlKeyCopied") : savedKeyLabel}</span>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  patch({ replaceKey: true });
                  setTimeout(() => keyField.current?.focus(), 0);
                }}
              >
                {t("mdlKeyChange")}
              </Button>
            </div>
          ) : (
            <>
              <PasswordField
                ref={keyField}
                id={field("key")}
                label={t("mdlApiKey")}
                showLabel={t("mdlKeyShow")}
                hideLabel={t("mdlKeyHide")}
                value={values.apiKey}
                onChange={(event) => patch({ apiKey: event.target.value })}
                hint={t("mdlKeyNote")}
                mono
                {...(shown("apiKey") ? { error: shown("apiKey") } : {})}
              />
              {keyRef !== null && saved ? (
                <Button variant="ghost" size="sm" onClick={() => patch({ replaceKey: false, apiKey: "" })}>
                  {t("mdlKeyUseSaved")}
                </Button>
              ) : null}
              <Checkbox
                label={t("keyRemember")}
                checked={values.remember}
                onChange={(event) => patch({ remember: event.target.checked })}
              />
              {values.remember ? (
                <Banner tone="warning">{t("keyRememberWarning")}</Banner>
              ) : (
                <Banner tone="info">{t("keySessionOnlyHint")}</Banner>
              )}
            </>
          )}
        </Section>
      ) : null}

      <Section>
        <TextField
          id={field("label")}
          label={t("mdlLabel")}
          value={values.label}
          maxLength={120}
          hint={t("mdlLabelHint")}
          onChange={(event) => patch({ label: event.target.value })}
          {...(shown("label") ? { error: shown("label") } : {})}
        />
      </Section>

      {info.custom || !baseVisible ? (
        <details className="model-form__advanced">
          <summary>{t("mdlAdvanced")}</summary>
          {info.custom ? (
            <div className="model-headers">
              <p className="note">{t("mdlHeadersHelp")}</p>
              {values.headers.map((row, index) => {
                const code = submitted ? issues.headers[index] : undefined;
                return (
                  <div className="model-headers__row" key={index}>
                    <TextField
                      id={field(`h-name-${index}`)}
                      label={t("mdlHeaderName")}
                      value={row.name}
                      mono
                      autoComplete="off"
                      spellCheck={false}
                      onChange={(event) =>
                        patch({
                          headers: values.headers.map((r, i) => (i === index ? { ...r, name: event.target.value } : r)),
                        })
                      }
                      {...(code ? { error: message(code) } : {})}
                    />
                    <PasswordField
                      id={field(`h-value-${index}`)}
                      label={t("mdlHeaderValue")}
                      showLabel={t("mdlKeyShow")}
                      hideLabel={t("mdlKeyHide")}
                      value={row.value}
                      mono
                      onChange={(event) =>
                        patch({
                          headers: values.headers.map((r, i) =>
                            i === index ? { ...r, value: event.target.value } : r,
                          ),
                        })
                      }
                    />
                    <IconButton
                      size="sm"
                      label={t("mdlHeaderRemove", { n: index + 1 })}
                      icon={<Trash2 size={18} strokeWidth={1.75} />}
                      onClick={() =>
                        patch({
                          headers: values.headers.filter((_, i) => i !== index),
                        })
                      }
                    />
                  </div>
                );
              })}
              <Button
                id={field("h-add")}
                variant="secondary"
                size="sm"
                icon={<Plus size={16} strokeWidth={1.75} />}
                aria-disabled={values.headers.length >= MAX_EXTRA_HEADERS || undefined}
                onClick={() => {
                  if (values.headers.length < MAX_EXTRA_HEADERS)
                    patch({
                      headers: [...values.headers, { name: "", value: "" }],
                    });
                }}
              >
                {t("mdlHeaderAdd")}
              </Button>
            </div>
          ) : (
            <TextField label={t("mdlBaseUrl")} value={info.baseUrl} readOnly mono hint={t("mdlBaseUrlPreset")} />
          )}
        </details>
      ) : null}

      <footer className="model-form__actions">
        <div className="model-form__strip" role="status" data-testid={testNow.state === "done" ? "form-test" : undefined}>
          {testNow.state === "done" && testNow.result ? (
            testNow.result.ok ? (
              <span className="model-form__strip-line model-form__strip-line--ok">
                <CircleCheck size={16} strokeWidth={1.75} aria-hidden="true" />
                {t("mdlTestOkMs", { ms: testNow.result.ms })}
              </span>
            ) : (
              <span className="model-form__strip-line model-form__strip-line--danger">
                <CircleAlert size={16} strokeWidth={1.75} aria-hidden="true" />
                {connectionMessage(testNow.result.code, locale)}
              </span>
            )
          ) : (
            <span className="model-form__strip-line">{t("mdlTestNote")}</span>
          )}
        </div>
        <div className="model-form__bar">
          <Button
            variant="secondary"
            icon={<Zap size={18} strokeWidth={1.75} />}
            loading={testNow.state === "running"}
            aria-label={t("mdlTestConnection")}
            onClick={() => void run("test")}
          >
            <span className="model-form__long">{t("mdlTestConnection")}</span>
            <span className="model-form__short" aria-hidden="true">
              {t("mdlTestConnectionShort")}
            </span>
          </Button>
          <div className="model-form__buttons">
            <Button variant="ghost" onClick={onCancel}>
              {t("mdlCancel")}
            </Button>
            <Button type="submit" variant="primary" loading={saving}>
              {t("mdlSave")}
            </Button>
          </div>
        </div>
      </footer>
    </form>
  );
}
