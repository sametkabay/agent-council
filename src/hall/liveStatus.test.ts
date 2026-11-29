import { describe, expect, it } from "vitest";
import { translate } from "@/i18n";
import { liveStatusText } from "./liveStatus";
import { initialStage, type StageState } from "./stage";

const t = (key: Parameters<typeof translate>[1], vars?: Record<string, string | number>) => translate("en", key, vars);
const at = (patch: Partial<StageState>, done = 0): StageState => {
  const base = initialStage(3, 2);
  return { ...base, ...patch, seats: base.seats.map((seat, index) => ({ ...seat, status: index < done ? "done" : "writing" })) };
};

describe("liveStatusText", () => {
  it("is one line: the round, the phase and the seats that are done", () => {
    expect(liveStatusText(at({ phase: "critique", round: 1, status: "running" }, 2), t)).toBe("Round 1/2 · Critique · 2/3 seats done");
    expect(liveStatusText(at({ phase: "answer", round: 1, status: "running" }, 0), t)).toBe("Round 1/2 · Answer · 0/3 seats done");
  });

  it("scoring and the referee have no seat count", () => {
    expect(liveStatusText(at({ phase: "score", round: 2, status: "running" }, 3), t)).toBe("Round 2/2 · Scoring");
    expect(liveStatusText(at({ phase: "referee", round: 2, status: "running" }, 3), t)).toBe("Round 2/2 · Referee");
  });

  it("says when the council is getting ready, done or stopped", () => {
    expect(liveStatusText(initialStage(3, 2), t)).toBe("The council is getting ready");
    expect(liveStatusText(at({ phase: "done", status: "completed" }), t)).toBe("The council is done");
    expect(liveStatusText(at({ phase: "failed", status: "failed" }), t)).toBe("The session stopped");
  });
});
