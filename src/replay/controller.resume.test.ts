import { describe, expect, it } from "vitest";
import { runCouncil } from "@/core/engine";
import { createMockModel } from "@/core/mockModel";
import type { CouncilEvent, ModelClient } from "@/core/types";
import { reduceAll, type StageState } from "@/hall/stage";
import { ReplayController, type StageControl } from "./controller";

const config = { question: "Q?", agentCount: 3, rounds: 2, seed: 4, hakemProfileId: null } as const;

async function stoppedLog(): Promise<CouncilEvent[]> {
  const broken: ModelClient = {
    async complete(request) {
      if (request.phase === "critique" && request.seat === 1) throw new Error("HTTP 500: boom");
      return createMockModel(4).complete(request);
    },
  };
  const error = await runCouncil(config, broken).catch((failure: unknown) => failure as { events: CouncilEvent[] });
  return error.events;
}

function setup() {
  let shown: StageState | null = null;
  const stage: StageControl = {
    push: () => undefined,
    flush: () => undefined,
    restore: (state) => {
      shown = state;
    },
    busy: () => false,
    setFloor: () => undefined,
  };
  const controller = new ReplayController({ stage, count: 3, rounds: 2, schedule: () => () => undefined });
  return { controller, shown: () => shown };
}

describe("the hall goes on with a session that stopped", () => {
  it("shows the log so far with the end open, then follows the resumed events", async () => {
    const old = await stoppedLog();
    const { controller, shown } = setup();
    controller.resumeLive(old);
    const open = controller.getSnapshot();
    expect(open.live).toBe(true);
    expect(open.position).toBe(old.filter((event) => event.cls === "core").length);
    expect(shown()?.seats.filter((seat) => seat.failed).length).toBe(1);

    const rest = await runCouncil(config, createMockModel(4), { resumeFrom: old });
    const fresh = rest.events.slice(old.length);
    for (const event of fresh) controller.pushLive(event);
    const done = controller.getSnapshot();
    expect(done.live).toBe(false);
    expect(done.applied.at(-1)?.type).toBe("session.completed");
    expect(controller.state().status).toBe("completed");
    expect(controller.state().failure).toBeNull();
  });
});

describe("the stage after session.resumed", () => {
  it("runs again, and the seat that gave up waits again while the finished ones stay finished", async () => {
    const old = await stoppedLog();
    const failedState = reduceAll(old);
    expect(failedState.status).toBe("failed");
    const gaveUp = failedState.seats.find((seat) => seat.failed)!;
    const resumed = { ...old.at(-1)!, type: "session.resumed", seq: old.at(-1)!.seq + 1, round: 1, phase: "critique", data: {} } as CouncilEvent;
    const state = reduceAll([...old, resumed]);
    expect(state.status).toBe("running");
    expect(state.phase).toBe("critique");
    expect(state.failure).toBeNull();
    const again = state.seats.find((seat) => seat.seat === gaveUp.seat)!;
    expect(again.failed).toBe(false);
    expect(again.status).toBe("reading");
    for (const seat of state.seats) if (seat.seat !== gaveUp.seat) expect(seat.status).toBe(failedState.seats[seat.seat]!.status);
  });
});
