import { Check, X } from "lucide-react";
import type { ReactElement } from "react";
import { translate, type Locale, type MessageKey } from "@/i18n";
import { activeStep, phaseSteps, type PhaseStep, type StepKind } from "./phaseSteps";
import { statusText } from "@/stage/status";
import type { StageState } from "./stage";

const LABELS: Record<StepKind, MessageKey> = {
  answer: "stepAnswer",
  critique: "stepCritique",
  revision: "stepRevision",
  result: "stepResult",
};

/**
 * Where the council is on its path: Answer, Critique, Revision … Result. Each step says its state
 * in words as well as in shape, so colour is never the only carrier. On a narrow screen only the
 * current step keeps its label on screen; the others keep it for assistive technology. On a phone
 * in a live session (`strip`) it is one line, "2/5 · Critique" with a dot per step (ui-ux-v3 §4.3).
 */
export function PhaseStepper({ state, locale, variant = "full" }: { state: StageState; locale: Locale; variant?: "full" | "strip" }): ReactElement {
  const t = (key: MessageKey, vars?: Record<string, string | number>) => translate(locale, key, vars);
  const steps = phaseSteps(state);
  const word = (step: PhaseStep) =>
    step.state === "done" ? t("stepState_done") : step.state === "active" ? t("stepState_active") : step.state === "failed" ? statusText("failed", t) : t("stepState_next");
  const marks = (step: PhaseStep) => (step.state === "done" ? <Check size={12} strokeWidth={3} /> : step.state === "failed" ? <X size={12} strokeWidth={3} /> : null);

  if (variant === "strip") {
    const at = Math.min(Math.max(activeStep(state), 0), steps.length - 1);
    const current = steps[at];
    return (
      <div className="ps-strip">
        <p className="ps-strip__count" aria-hidden="true">
          {t("stepStrip", { n: at + 1, total: steps.length, label: current ? t(LABELS[current.kind]) : "" })}
        </p>
        <ol className="ps ps--dots" aria-label={t("stepsLabel")}>
          {steps.map((step, index) => (
            <li key={index} className="ps-step" data-state={step.state} data-kind={step.kind} aria-current={step.state === "active" ? "step" : undefined}>
              <span className="ps-dot" aria-hidden="true">
                {marks(step)}
              </span>
              <span className="ps-label-sr">
                {t(LABELS[step.kind])}, {word(step)}
              </span>
            </li>
          ))}
        </ol>
      </div>
    );
  }

  return (
    <ol className="ps" aria-label={t("stepsLabel")}>
      {steps.map((step, index) => (
        <li key={index} className="ps-step" data-state={step.state} data-kind={step.kind} aria-current={step.state === "active" ? "step" : undefined}>
          <span className="ps-dot" aria-hidden="true">
            {marks(step)}
          </span>
          <span className="ps-label">{t(LABELS[step.kind])}</span>
          <span className="ps-label-sr">, {word(step)}</span>
        </li>
      ))}
    </ol>
  );
}
