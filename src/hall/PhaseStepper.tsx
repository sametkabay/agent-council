import { Check, X } from "lucide-react";
import type { ReactElement } from "react";
import { translate, type Locale, type MessageKey } from "@/i18n";
import { phaseSteps, type StepKind } from "./phaseSteps";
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
 * current step keeps its label on screen; the others keep it for assistive technology.
 */
export function PhaseStepper({ state, locale }: { state: StageState; locale: Locale }): ReactElement {
  const t = (key: MessageKey, vars?: Record<string, string | number>) => translate(locale, key, vars);
  const steps = phaseSteps(state);
  return (
    <ol className="ps" aria-label={t("stepsLabel")}>
      {steps.map((step, index) => {
        const label = t(LABELS[step.kind]);
        const word = step.state === "done" ? t("stepState_done") : step.state === "active" ? t("stepState_active") : step.state === "failed" ? statusText("failed", t) : t("stepState_next");
        return (
          <li
            key={index}
            className="ps-step"
            data-state={step.state}
            data-kind={step.kind}
            aria-current={step.state === "active" ? "step" : undefined}
          >
            <span className="ps-dot" aria-hidden="true">
              {step.state === "done" ? <Check size={12} strokeWidth={3} /> : step.state === "failed" ? <X size={12} strokeWidth={3} /> : null}
            </span>
            <span className="ps-label">{label}</span>
            <span className="ps-label-sr">, {word}</span>
          </li>
        );
      })}
    </ol>
  );
}
