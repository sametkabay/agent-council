import { useState } from "react";
import { PROVIDER_IDS, type ProviderId } from "@/core/config";
import { LIMITS } from "@/core/types";
import { translate, type Locale, type MessageKey } from "@/i18n";
import { PROVIDERS } from "@/providers-http";
import type { KeyVault } from "@/vault/keyVault";
import { describeIssue } from "./issues";
import {
  estimateCalls,
  withAgentCount,
  withRounds,
  type RefereeChoice,
  type SeatDraft,
  type SetupDraft,
  type SetupIssue,
} from "./setup";

interface SetupFormProps {
  locale: Locale;
  draft: SetupDraft;
  onDraft: (draft: SetupDraft) => void;
  question: string;
  onQuestion: (question: string) => void;
  vault: KeyVault;
  issues: SetupIssue[];
  /** Bumped when a key changes, so the issue list is recomputed. */
  onKeysChanged: () => void;
  onStart: () => void;
}

interface ModelPickerProps {
  locale: Locale;
  provider: ProviderId | "";
  model: string;
  label: string;
  onChange: (next: { provider: ProviderId | ""; model: string }) => void;
}

/**
 * This form predates the model library and has no field for a base URL or an auth mode, so it
 * offers only the providers that need neither. The composer (WP5) replaces it.
 */
const FORM_PROVIDERS: readonly ProviderId[] = ["openai", "anthropic", "openrouter", "gemini"];

function ModelPicker({ locale, provider, model, label, onChange }: ModelPickerProps) {
  const t = (key: MessageKey) => translate(locale, key);
  return (
    <fieldset className="seat-row">
      <legend>{label}</legend>
      <label>
        <span>{t("provider")}</span>
        <select
          value={provider}
          onChange={(event) => onChange({ provider: event.target.value as ProviderId | "", model })}
        >
          <option value="">{t("providerPick")}</option>
          {FORM_PROVIDERS.map((id) => (
            <option key={id} value={id}>
              {PROVIDERS[id].name}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span>{t("model")}</span>
        <input
          type="text"
          value={model}
          placeholder={t("modelPlaceholder")}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => onChange({ provider, model: event.target.value })}
        />
      </label>
    </fieldset>
  );
}

interface KeyFieldProps {
  locale: Locale;
  provider: ProviderId;
  vault: KeyVault;
  onChanged: () => void;
}

function KeyField({ locale, provider, vault, onChanged }: KeyFieldProps) {
  const [value, setValue] = useState(() => vault.get(provider) ?? "");
  const [remember, setRemember] = useState(() => vault.isRemembered(provider));
  const save = (nextValue: string, nextRemember: boolean) => {
    setValue(nextValue);
    setRemember(nextRemember);
    vault.set(provider, nextValue, nextRemember);
    onChanged();
  };
  return (
    <div className="key-row">
      <label>
        <span>{translate(locale, "keyFor", { provider: PROVIDERS[provider].name })}</span>
        <input
          type="password"
          value={value}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => save(event.target.value, remember)}
        />
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={remember}
          disabled={value === ""}
          onChange={(event) => save(value, event.target.checked)}
        />
        <span>{translate(locale, "keyRemember")}</span>
      </label>
      <p className="note key-warning" role="note">
        {translate(locale, "keyRememberWarning")}
      </p>
      <button type="button" onClick={() => save("", false)} disabled={value === ""}>
        {translate(locale, "keyForget")}
      </button>
    </div>
  );
}

function usedProviders(draft: SetupDraft): ProviderId[] {
  const used = new Set<ProviderId>();
  for (const seat of draft.seats.slice(0, draft.agentCount)) {
    if (seat.provider !== "") used.add(seat.provider);
  }
  if (draft.referee.mode === "model" && draft.referee.provider !== "") {
    used.add(draft.referee.provider);
  }
  return PROVIDER_IDS.filter((id) => used.has(id));
}

export function SetupForm(props: SetupFormProps) {
  const { locale, draft, onDraft, vault, issues } = props;
  // A blank form is not an error: the list of what is missing appears once the user has touched the form.
  const [touched, setTouched] = useState(false);
  const t = (key: MessageKey) => translate(locale, key);
  const referee = draft.referee;
  const setSeat = (index: number, next: SeatDraft) =>
    onDraft({ ...draft, seats: draft.seats.map((seat, at) => (at === index ? next : seat)) });
  const setReferee = (next: RefereeChoice) => onDraft({ ...draft, referee: next });
  const question = props.question.trim();
  const blocked = issues.length > 0 || question === "";
  const providers = usedProviders(draft);

  return (
    <form
      className="panel setup"
      onChange={() => setTouched(true)}
      onSubmit={(event) => {
        event.preventDefault();
        setTouched(true);
        if (!blocked) props.onStart();
      }}
    >
      <h2>{t("setup")}</h2>
      <p>{t("lead")}</p>

      <label className="block">
        <span>{t("question")}</span>
        <textarea
          id="setup-question"
          value={props.question}
          rows={3}
          placeholder={t("questionPlaceholder")}
          onChange={(event) => props.onQuestion(event.target.value)}
        />
      </label>

      <div className="pair">
        <label>
          <span>{t("agentCount")}</span>
          <input
            type="number"
            min={LIMITS.minAgents}
            max={LIMITS.maxAgents}
            value={draft.agentCount}
            onChange={(event) => onDraft(withAgentCount(draft, Number(event.target.value)))}
          />
        </label>
        <label>
          <span>{t("roundCount")}</span>
          <input
            type="number"
            min={LIMITS.minRounds}
            max={LIMITS.maxRounds}
            value={draft.rounds}
            onChange={(event) => onDraft(withRounds(draft, Number(event.target.value)))}
          />
        </label>
      </div>

      {draft.seats.slice(0, draft.agentCount).map((seat, index) => (
        <ModelPicker
          key={index}
          locale={locale}
          label={translate(locale, "seat", { n: index + 1 })}
          provider={seat.provider}
          model={seat.model}
          onChange={(next) => setSeat(index, next)}
        />
      ))}

      <fieldset className="referee">
        <legend>{t("referee")}</legend>
        <p className="note">{t("refereeHelp")}</p>
        <label>
          <select
            aria-label={t("referee")}
            value={referee.mode}
            onChange={(event) => {
              const mode = event.target.value;
              if (mode === "none") setReferee({ mode: "none" });
              else if (mode === "model") setReferee({ mode: "model", provider: "", model: "" });
              else setReferee({ mode: "unset" });
            }}
          >
            <option value="unset">{t("refereePick")}</option>
            <option value="none">{t("refereeNone")}</option>
            <option value="model">{t("refereeModel")}</option>
          </select>
        </label>
        {referee.mode === "model" ? (
          <ModelPicker
            locale={locale}
            label={t("referee")}
            provider={referee.provider}
            model={referee.model}
            onChange={(next) => setReferee({ mode: "model", ...next })}
          />
        ) : null}
      </fieldset>

      {providers.length > 0 ? (
        <fieldset className="keys">
          <legend>{t("keys")}</legend>
          <p className="note">{t("keysHelp")}</p>
          {providers.map((provider) => (
            <KeyField
              key={provider}
              locale={locale}
              provider={provider}
              vault={vault}
              onChanged={props.onKeysChanged}
            />
          ))}
        </fieldset>
      ) : null}

      {touched && issues.length > 0 ? (
        <div role="status">
          <ul className="issues">
            {issues.map((issue, index) => (
              <li key={index}>{describeIssue(locale, issue)}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <p className="note">
        {translate(locale, "cost", { n: estimateCalls(draft.agentCount, draft.rounds) })}{" "}
        {referee.mode === "model" ? t("costReferee") : ""}
      </p>
      <button type="submit" className="primary" disabled={blocked}>
        {t("start")}
      </button>
    </form>
  );
}
