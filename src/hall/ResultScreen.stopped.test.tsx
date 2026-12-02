// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runCouncil } from "@/core/engine";
import { createMockModel } from "@/core/mockModel";
import type { CouncilEvent, ModelClient } from "@/core/types";
import type { SessionRecord } from "@/storage/db";
import { installDialogPolyfill } from "@/testing/domHelpers";
import { testConfig } from "@/testing/testConfig";
import { ResultScreen } from "./ResultScreen";
import { buildResultView } from "./resultView";

beforeEach(installDialogPolyfill);
afterEach(cleanup);

/** The user stops the session while seat 2 is still writing its first answer: two answers are done. */
async function stoppedRecord(): Promise<SessionRecord> {
  const cut: ModelClient = {
    async complete(request) {
      if (request.seat === 2) throw new Error("Cancelled");
      return createMockModel(3).complete(request);
    },
  };
  const error = await runCouncil({ question: "Pick one.", agentCount: 3, rounds: 2, seed: 3, hakemProfileId: null }, cut).catch(
    (failure: unknown) => failure as { events: CouncilEvent[] },
  );
  return { sid: "S1", createdAt: 1, question: "Pick one.", status: "failed", winnerSeat: null, config: testConfig(), events: error.events, lazy: {} };
}

async function renderStopped(locale: "en" | "tr" = "en", extra: { onInspect?: () => void } = {}) {
  const record = await stoppedRecord();
  const view = buildResultView(record.events);
  render(<ResultScreen locale={locale} view={view} record={record} onSummarize={async () => ({ ok: false, reason: "x" })} onNew={() => undefined} {...extra} />);
  return view;
}

/** A scoring round finished before the stop: seat 0 has a median score, seat 1 has none. */
function withScore(record: SessionRecord): SessionRecord {
  const scores: CouncilEvent = {
    seq: 999,
    cls: "core",
    type: "scores.computed",
    seat: null,
    round: 1,
    phase: "score",
    data: { round: 1, table: [{ seat: 0, median: 8 }] },
  } as unknown as CouncilEvent;
  const at = record.events.findIndex((event) => event.type === "session.failed");
  return { ...record, events: [...record.events.slice(0, at), scores, ...record.events.slice(at)] };
}

describe("a stopped session with scores", () => {
  it("says the scores so far are kept, and shows the score on the answer that has one", async () => {
    const record = withScore(await stoppedRecord());
    render(<ResultScreen locale="en" view={buildResultView(record.events)} record={record} onSummarize={async () => ({ ok: false, reason: "x" })} onNew={() => undefined} />);
    expect(screen.getByText("What was finished is saved in History. Scores so far are kept.")).toBeTruthy();
    expect(screen.queryByText(/Nothing was scored/)).toBeNull();
    const items = [...screen.getByRole("region", { name: "Finished answers (2/3)" }).querySelectorAll<HTMLElement>(".answer-row")];
    expect(items[0]!.textContent).toContain("score 8");
    expect(items[0]!.textContent).not.toContain("not scored");
    expect(items[1]!.textContent).toContain("not scored");
  });
});

describe("a stopped session on the result screen", () => {
  it("is a partial result: a neutral banner with the count, never the danger one", async () => {
    const view = await renderStopped();
    expect(view.stopped).toBe(true);
    expect(view.failedSeat).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText("The session did not finish")).toBeNull();
    expect(screen.getByText("You stopped the session · 2/3 answers finished")).toBeTruthy();
    expect(screen.queryByText("Winning answer")).toBeNull();
  });

  it("lists the answers that finished, each readable in full, and says they were not scored", async () => {
    await renderStopped();
    const list = screen.getByRole("region", { name: "Finished answers (2/3)" });
    const items = [...list.querySelectorAll<HTMLElement>(".answer-row")];
    expect(items).toHaveLength(2);
    expect(items[0]!.textContent).toContain("not scored");
    // The row opens with its own button, and its reader button is there once it is open.
    fireEvent.click(within(items[0]!).getByRole("button", { expanded: false }));
    fireEvent.click(within(items[0]!).getByRole("button", { name: /Open in reader|Read more/ }));
    expect(screen.getByTestId("seat-reader")).toBeTruthy();
    expect(screen.getByTestId("seat-reader").getAttribute("data-seat")).toBe("0");
  });

  it("offers to watch the process, and says it in Turkish", async () => {
    const onInspect = vi.fn();
    await renderStopped("en", { onInspect });
    fireEvent.click(screen.getByRole("button", { name: "Watch the process" }));
    expect(onInspect).toHaveBeenCalledTimes(1);
    cleanup();
    await renderStopped("tr");
    expect(screen.getByText("Oturumu durdurdun · 2/3 cevap tamamlandı")).toBeTruthy();
  });
});

describe("continuing a stopped session", () => {
  it("offers Continue as the main action next to the stopped banner and calls onResume", async () => {
    const record = await stoppedRecord();
    const onResume = vi.fn();
    render(<ResultScreen locale="en" view={buildResultView(record.events)} record={record} onSummarize={async () => ({ ok: false, reason: "x" })} onNew={() => undefined} onResume={onResume} />);
    const button = screen.getByRole("button", { name: "Continue" });
    expect(button.className).toContain("btn--primary");
    fireEvent.click(button);
    expect(onResume).toHaveBeenCalledTimes(1);
  });

  it("has no Continue button when there is nothing to continue from", async () => {
    await renderStopped();
    expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
  });
});
