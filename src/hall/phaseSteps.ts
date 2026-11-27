import type { StageState } from "./stage";

export type StepKind = "answer" | "critique" | "revision" | "result";
export type StepState = "done" | "active" | "next" | "failed";

export interface PhaseStep {
  kind: StepKind;
  /** The round the step belongs to (1 for the answer, the last for the result). */
  round: number;
  state: StepState;
}

/** The council's path: answer, then (critique, revision) for every round but the last, a last critique, the result. */
export function stepPlan(rounds: number): { kind: StepKind; round: number }[] {
  const plan: { kind: StepKind; round: number }[] = [{ kind: "answer", round: 1 }];
  for (let round = 1; round < rounds; round += 1) {
    plan.push({ kind: "critique", round }, { kind: "revision", round: round + 1 });
  }
  plan.push({ kind: "critique", round: rounds }, { kind: "result", round: rounds });
  return plan;
}

/** Which step the stage is in: -1 before anything started, `length` once everything is done. */
export function activeStep(state: StageState): number {
  const length = stepPlan(state.rounds).length;
  if (state.status === "completed" || state.phase === "done") return length;
  switch (state.phase) {
    case "idle":
      return -1;
    case "answer":
      return 0;
    case "critique":
    case "score":
      return 2 * state.round - 1;
    case "revise":
      return 2 * state.round - 2;
    case "referee":
      return length - 1;
    case "failed": {
      // The step that was running when the session broke: read it off the seats' last paper.
      const seat = state.seats.find((candidate) => !candidate.failed && candidate.status !== "idle") ?? state.seats[0];
      if (!seat || seat.status === "idle") return 0;
      return seat.kind === "answer" ? 0 : seat.kind === "critique" ? 2 * state.round - 1 : 2 * state.round - 2;
    }
    default:
      return -1;
  }
}

export function phaseSteps(state: StageState): PhaseStep[] {
  const at = activeStep(state);
  const failed = state.status === "failed" || state.phase === "failed";
  return stepPlan(state.rounds).map((step, index) => ({
    ...step,
    state: index < at ? "done" : index === at ? (failed ? "failed" : "active") : "next",
  }));
}
