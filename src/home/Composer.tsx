import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { describeIssue } from "@/hall/issues";
import {
  assignSameModel,
  clearSeats,
  distributeModels,
  estimateCalls,
  QUESTION_MAX_CHARS,
  repeatedModel,
  withAgentCount,
  withReferee,
  withRounds,
  withSeat,
  type SetupDraft,
  type SetupIssue,
} from "@/hall/setup";
import { LIMITS } from "@/core/types";
import { translate, type Locale, type MessageKey } from "@/i18n";
import type { ModelEntry } from "@/models/types";
import { Badge } from "@/ui/Badge.tsx";
import { Button } from "@/ui/Button.tsx";
import { ErrorSummary, type FieldError } from "@/ui/ErrorSummary.tsx";
import { Kbd } from "@/ui/Kbd.tsx";
import { Listbox, type ListboxOption } from "@/ui/Listbox.tsx";
import { startShortcutLabel } from "@/ui/modKey.ts";
import { Segmented } from "@/ui/Segmented.tsx";
import { Stepper } from "@/ui/Stepper.tsx";
import type { KeyVault } from "@/vault/keyVault";
import { modelSubtitle } from "./modelSubtitle";
import { SeatChip } from "./SeatChip";
import { SeatMenu } from "./SeatMenu";

type KeyIssue = Extract<SetupIssue, { code: "key_missing" }>;

export interface ComposerProps {
  locale: Locale;
  draft: SetupDraft;
  onDraft: (draft: SetupDraft) => void;
  question: string;
  onQuestion: (question: string) => void;
  models: readonly ModelEntry[];
  vault: KeyVault;
  /** The seats or the referee came back from the last visit and have not been touched since. */
  restored: { seats: boolean; referee: boolean };
  /** Everything that blocks a start now. The composer shows them only after a start was tried. */
  issues: readonly SetupIssue[];
  /** Called only when nothing blocks the start. */
  onStart: () => void;
  /** "Add a new model…" in the picker of seat `seat`: Settings opens, and the new model comes back to that seat. */
  onAddModel: (seat: number) => void;
  /** "Enter the key" next to a missing-key line. */
  onEnterKey: (issue: KeyIssue) => void;
  /** "Test it" next to a model that has no passing test: Settings opens on that model's row. */
  onTestModel?: (modelId: string) => void;
}

/** Which field a line of the summary leads to. */
function fieldFor(issue: SetupIssue, draft: SetupDraft, models: readonly ModelEntry[]): string {
  switch (issue.code) {
    case "question_empty":
      return "setup-question";
    case "seat_empty":
    case "seat_model_missing":
      return `seat-chip-${issue.seat}`;
    case "referee_unset":
    case "referee_model_missing":
      return "setup-referee";
    case "key_missing": {
      const seat = draft.seatModelIds
        .slice(0, draft.agentCount)
        .findIndex((id) => id !== null && models.find((model) => model.id === id)?.keyRef === issue.keyRef);
      return seat >= 0 ? `seat-chip-${seat}` : "setup-referee";
    }
  }
}

/**
 * The lines of the summary (ui-ux-v3 §4.2). Seats with no model are one line, "3 seats have no model
 * yet", that leads to the first of them; the question, the referee and each key keep their own line.
 */
function summaryLines(
  issues: readonly SetupIssue[],
  draft: SetupDraft,
  models: readonly ModelEntry[],
  locale: Locale,
  t: (key: MessageKey, vars?: Record<string, string | number>) => string,
  onEnterKey: (issue: KeyIssue) => void,
): FieldError[] {
  const empty = issues.filter((issue): issue is Extract<SetupIssue, { code: "seat_empty" }> => issue.code === "seat_empty");
  const lines: FieldError[] = [];
  let emptyDone = false;
  for (const issue of issues) {
    if (issue.code === "seat_empty" && empty.length > 1) {
      if (emptyDone) continue;
      emptyDone = true;
      lines.push({ fieldId: `seat-chip-${empty[0]!.seat}`, message: t("cmpIssueSeats", { n: empty.length }) });
      continue;
    }
    lines.push({
      fieldId: fieldFor(issue, draft, models),
      message: describeIssue(locale, issue),
      ...(issue.code === "key_missing" ? { action: { label: t("cmpEnterKey"), onClick: () => onEnterKey(issue) } } : {}),
    });
  }
  return lines;
}

/**
 * The new-session form (ui-ux-v2 §5), the home screen of the ready mode. A question, N seats that
 * take a model from the library and nothing else, rounds, and the referee, who has no default.
 * Problems show up only once a start was tried: first as a summary that leads to each field.
 */
export function Composer(props: ComposerProps) {
  const { locale, draft, onDraft, models, vault, restored, issues } = props;
  const t = (key: MessageKey, vars?: Record<string, string | number>) => translate(locale, key, vars);
  const [tried, setTried] = useState(false);
  const summary = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const [focusSummary, setFocusSummary] = useState(0);

  // The question grows with what is typed, from three lines up to ten.
  useLayoutEffect(() => {
    const field = area.current;
    if (!field) return;
    field.style.height = "auto";
    field.style.height = `${field.scrollHeight + (field.offsetHeight - field.clientHeight)}px`;
  }, [props.question]);

  useEffect(() => {
    if (focusSummary > 0) summary.current?.focus();
  }, [focusSummary]);

  const submit = () => {
    if (issues.length > 0) {
      setTried(true);
      setFocusSummary((n) => n + 1);
      return;
    }
    props.onStart();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLFormElement>) => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey) {
      event.preventDefault();
      submit();
    }
  };

  if (models.length === 0) {
    return (
      <section className="composer glass" aria-label={t("cmpTitle")}>
        <p className="composer__empty">{t("cmpNoModels")}</p>
      </section>
    );
  }

  const errors: FieldError[] = tried ? summaryLines(issues, draft, models, locale, t, props.onEnterKey) : [];

  const seats = draft.seatModelIds.slice(0, draft.agentCount);
  const refereeModel = models.find((model) => model.id === draft.referee);
  const refereeOptions: ListboxOption[] = [
    { value: "none", label: t("cmpRefereeNone") },
    ...models.map((model) => ({ value: model.id, label: model.label, description: modelSubtitle(model, t) })),
  ];
  const near = props.question.length > QUESTION_MAX_CHARS * 0.8;
  const single = models.length === 1 ? models[0] : undefined;
  const hasEmpty = seats.some((id) => id === null);
  const anySeat = draft.seatModelIds.some((id) => id !== null);
  const canSame = models.length > 1 && draft.seatModelIds[0] !== null;
  const canSpread = models.length > 1;

  return (
    <form
      className="composer glass"
      aria-labelledby="composer-title"
      noValidate
      onKeyDown={onKeyDown}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <h2 id="composer-title" className="composer__title">
        {t("cmpTitle")}
      </h2>

      <ErrorSummary ref={summary} title={t("cmpErrorTitle")} errors={errors} />

      <div className="composer__question">
        <textarea
          ref={area}
          id="setup-question"
          className="input input--area composer__area"
          aria-labelledby="composer-title"
          rows={3}
          maxLength={QUESTION_MAX_CHARS}
          value={props.question}
          placeholder={t("questionPlaceholder")}
          aria-invalid={tried && issues.some((issue) => issue.code === "question_empty") ? true : undefined}
          onChange={(event) => props.onQuestion(event.target.value)}
        />
        {near ? (
          <p className="composer__count" aria-live="polite">
            {props.question.length} / {QUESTION_MAX_CHARS}
          </p>
        ) : null}
      </div>

      <div className="composer__seats">
        <div className="composer__seats-head">
          <span className="composer__label" id="composer-agents-label">
            {t("cmpAgents")}
            {restored.seats && anySeat ? <Badge>{t("cmpLast")}</Badge> : null}
          </span>
          <Stepper
            value={draft.agentCount}
            min={LIMITS.minAgents}
            max={LIMITS.maxAgents}
            label={t("cmpAgents")}
            decreaseLabel={t("cmpAgentsFewer")}
            increaseLabel={t("cmpAgentsMore")}
            onChange={(count) => onDraft(withAgentCount(draft, count))}
          />
          {canSame || canSpread || anySeat ? (
            <div className="composer__more">
              <SeatMenu
                t={t}
                canSame={canSame}
                canSpread={canSpread}
                canClear={anySeat}
                onSame={() => onDraft(assignSameModel(draft))}
                onSpread={() => onDraft(distributeModels(draft, models))}
                onClear={() => onDraft(clearSeats(draft))}
              />
            </div>
          ) : null}
        </div>
        <ul className="composer__chips" aria-label={t("cmpSeats")}>
          {seats.map((id, seat) => (
            <li key={seat}>
              <SeatChip
                t={t}
                seat={seat}
                modelId={id}
                models={models}
                vault={vault}
                onSelect={(modelId) => onDraft(withSeat(draft, seat, modelId))}
                onAdd={() => props.onAddModel(seat)}
              />
            </li>
          ))}
        </ul>
        <UntestedNote t={t} models={seatModels(seats, models)} onTestModel={props.onTestModel} />
      </div>

      {single && hasEmpty ? (
        <p className="composer__note">
          <button type="button" className="link-button" onClick={() => onDraft(assignSameModel(draft, single.id))}>
            {t("cmpSameLink")}
          </button>
        </p>
      ) : null}
      {repeatedModel(draft) ? <p className="composer__note">{t("cmpRepeat")}</p> : null}

      <div className="composer__settings">
        <div className="composer__field">
          <span className="composer__label" id="composer-rounds-label">
            {t("cmpRounds")}
          </span>
          <Segmented
            size="sm"
            label={t("cmpRounds")}
            value={String(draft.rounds)}
            options={Array.from({ length: LIMITS.maxRounds - LIMITS.minRounds + 1 }, (_, index) => {
              const rounds = String(LIMITS.minRounds + index);
              return { value: rounds, label: rounds };
            })}
            onChange={(value) => onDraft(withRounds(draft, Number(value)))}
          />
        </div>
        <div className="composer__field composer__referee" data-unset={draft.referee === "unset" ? "true" : undefined}>
          <span className="composer__label" id="setup-referee-label">
            {t("cmpReferee")}
            {restored.referee && draft.referee !== "unset" ? <Badge>{t("cmpLast")}</Badge> : null}
          </span>
          <Listbox
            id="setup-referee"
            size="sm"
            label={t("cmpReferee")}
            labelledBy="setup-referee-label"
            placeholder={t("cmpRefereePick")}
            value={draft.referee === "unset" || (draft.referee !== "none" && !refereeModel) ? null : draft.referee}
            options={refereeOptions}
            invalid={tried && issues.some((issue) => issue.code === "referee_unset" || issue.code === "referee_model_missing")}
            onChange={(value) => onDraft(withReferee(draft, value))}
          />
        </div>
      </div>

      <div className="composer__foot">
        <p className="composer__cost">
          {t("cmpCost", { n: estimateCalls(draft.agentCount, draft.rounds) })} {refereeModel ? t("cmpCostReferee") : ""}
        </p>
        <Button type="submit" variant="primary" size="lg" aria-keyshortcuts="Control+Enter Meta+Enter">
          {t("cmpStart")}
          <Kbd className="kbd-hint">{startShortcutLabel()}</Kbd>
        </Button>
      </div>
    </form>
  );
}

/** The models the seats hold, in seat order; a seat with no model or a removed one has none. */
function seatModels(seats: readonly (string | null)[], models: readonly ModelEntry[]): ModelEntry[] {
  return seats.flatMap((id) => {
    const model = models.find((entry) => entry.id === id);
    return model ? [model] : [];
  });
}

/**
 * The first seat's model that has not passed a test (ui-ux-v4 §4.1). It does not block the start: it names the
 * fact and offers the test. A line is always kept (empty when all pass) so the composer never moves.
 */
function UntestedNote({ t, models, onTestModel }: { t: (key: MessageKey, vars?: Record<string, string | number>) => string; models: readonly ModelEntry[]; onTestModel?: ((modelId: string) => void) | undefined }) {
  const model = models.find((entry) => entry.lastTest === undefined || entry.lastTest.ok === false);
  if (!model) return <p className="composer__test" data-state="none" aria-hidden="true" />;
  const failed = model.lastTest !== undefined;
  return (
    <p className="composer__test" data-state={failed ? "failed" : "untested"}>
      <span>{failed ? t("cmpTestFailed") : t("cmpTestNone")}</span>
      <span aria-hidden="true"> · </span>
      {onTestModel ? (
        <button type="button" className="link-button" onClick={() => onTestModel(model.id)}>
          {t("cmpTestNow")}
        </button>
      ) : null}
    </p>
  );
}

