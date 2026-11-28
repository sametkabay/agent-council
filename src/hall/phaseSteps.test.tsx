// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { runCouncil } from "@/core/engine";
import { createMockModel } from "@/core/mockModel";
import type { CouncilEvent } from "@/core/types";
import { PhaseStepper } from "./PhaseStepper.tsx";
import { activeStep, phaseSteps, stepPlan } from "./phaseSteps.ts";
import { initialStage, reduceAll, reduceStage, type StageState } from "./stage.ts";

afterEach(cleanup);

async function log(count = 3, rounds = 2): Promise<CouncilEvent[]> {
  const result = await runCouncil({ question: "Pick one.", agentCount: count, rounds, seed: 4, hakemProfileId: null }, createMockModel(4));
  return result.events;
}

function stateAt(events: readonly CouncilEvent[], count: number, rounds: number, stop: (event: CouncilEvent) => boolean): StageState {
  let state = initialStage(count, rounds);
  for (const event of events) {
    state = reduceStage(state, event);
    if (stop(event)) return state;
  }
  throw new Error("never reached");
}

describe("the council's path", () => {
  it("is answer, then critique and revision for every round but the last, a last critique, the result", () => {
    expect(stepPlan(2).map((step) => step.kind)).toEqual(["answer", "critique", "revision", "critique", "result"]);
    expect(stepPlan(3).map((step) => step.kind)).toEqual(["answer", "critique", "revision", "critique", "revision", "critique", "result"]);
    expect(stepPlan(4)).toHaveLength(9);
    expect(stepPlan(3).map((step) => step.round)).toEqual([1, 1, 2, 2, 3, 3, 3]);
  });

  it("follows the stage from before the start to the end", async () => {
    const events = await log(3, 2);
    expect(activeStep(initialStage(3, 2))).toBe(-1);
    const answering = stateAt(events, 3, 2, (e) => e.type === "phase.started" && e.phase === "answer");
    expect(activeStep(answering)).toBe(0);
    const critiquing = stateAt(events, 3, 2, (e) => e.type === "phase.started" && e.phase === "critique" && e.round === 1);
    expect(activeStep(critiquing)).toBe(1);
    const revising = stateAt(events, 3, 2, (e) => e.type === "phase.started" && e.phase === "revise");
    expect(activeStep(revising)).toBe(2);
    const second = stateAt(events, 3, 2, (e) => e.type === "phase.started" && e.phase === "critique" && e.round === 2);
    expect(activeStep(second)).toBe(3);
    const done = reduceAll(events, 3);
    expect(activeStep(done)).toBe(stepPlan(2).length);
    expect(phaseSteps(done).every((step) => step.state === "done")).toBe(true);
  });

  it("marks the steps before the active one done and the ones after next", async () => {
    const events = await log(3, 2);
    const state = stateAt(events, 3, 2, (e) => e.type === "phase.started" && e.phase === "revise");
    expect(phaseSteps(state).map((step) => step.state)).toEqual(["done", "done", "active", "next", "next"]);
    expect(phaseSteps(initialStage(3, 2)).every((step) => step.state === "next")).toBe(true);
  });

  it("a failed session marks the step it broke on", async () => {
    const events = await log(3, 2);
    const during = stateAt(events, 3, 2, (e) => e.type === "phase.started" && e.phase === "revise");
    const failed = reduceStage(during, { ...events[0]!, type: "session.failed", data: { message: "boom" } });
    const steps = phaseSteps(failed);
    expect(steps.filter((step) => step.state === "failed")).toHaveLength(1);
    expect(steps[2]!.state).toBe("failed");
    const early = reduceStage(initialStage(3, 2), { ...events[0]!, type: "session.failed", data: { message: "boom" } });
    expect(phaseSteps(early)[0]!.state).toBe("failed");
  });
});

describe("PhaseStepper", () => {
  it("is a labelled list that says each step's state in words, and marks the current one", async () => {
    const events = await log(3, 2);
    const state = stateAt(events, 3, 2, (e) => e.type === "phase.started" && e.phase === "revise");
    render(<PhaseStepper state={state} locale="en" />);
    const list = screen.getByRole("list", { name: "Progress of the council" });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(5);
    expect(items.map((item) => item.textContent)).toEqual([
      "Answer, done",
      "Critique, done",
      "Revision, in progress",
      "Critique, next",
      "Result, next",
    ]);
    expect(items[2]!.getAttribute("aria-current")).toBe("step");
    expect(items[0]!.getAttribute("aria-current")).toBeNull();
  });

  it("speaks Turkish and shows a failed step as such", async () => {
    const events = await log(3, 2);
    const during = stateAt(events, 3, 2, (e) => e.type === "phase.started" && e.phase === "revise");
    const failed = reduceStage(during, { ...events[0]!, type: "session.failed", data: { message: "boom" } });
    render(<PhaseStepper state={failed} locale="tr" />);
    expect(screen.getByRole("list", { name: "Kurulun ilerleyişi" })).toBeTruthy();
    const items = screen.getAllByRole("listitem");
    expect(items[2]!.textContent).toContain("Revizyon");
    expect(items[2]!.getAttribute("data-state")).toBe("failed");
    expect(items[2]!.textContent).toContain("Hata");
  });
});
