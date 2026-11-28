// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runCouncil } from "@/core/engine";
import { createMockModel } from "@/core/mockModel";
import type { CouncilEvent, ModelClient } from "@/core/types";
import type { SessionRecord } from "@/storage/db";
import { testConfig } from "@/testing/testConfig";
import { ResultScreen } from "./ResultScreen";
import { buildResultView } from "./resultView";

afterEach(cleanup);

async function failedRecord(): Promise<SessionRecord> {
  const broken: ModelClient = {
    async complete(request) {
      if (request.seat === 1) throw new Error("quota exceeded");
      return createMockModel(3).complete(request);
    },
  };
  const error = await runCouncil({ question: "Pick one.", agentCount: 3, rounds: 2, seed: 3, hakemProfileId: null }, broken).catch(
    (failure: unknown) => failure as { events: CouncilEvent[] },
  );
  return { sid: "F1", createdAt: 1, question: "Pick one.", status: "failed", winnerSeat: null, config: testConfig(), events: error.events, lazy: {} };
}

async function renderFailed(props: { onInspect?: () => void; onTestModel?: () => void; locale?: "en" | "tr" }) {
  const record = await failedRecord();
  render(<ResultScreen locale={props.locale ?? "en"} view={buildResultView(record.events)} record={record} onSummarize={async () => ({ ok: false, reason: "x" })} onNew={() => undefined} {...props} />);
}

describe("failed session on the result screen", () => {
  it("is a danger banner that announces itself, with the title and the reason", async () => {
    await renderFailed({ onInspect: () => undefined, onTestModel: () => undefined });
    const alert = screen.getByRole("alert");
    expect(alert.classList.contains("banner--danger")).toBe(true);
    expect(alert.querySelector("svg.banner__icon")).toBeTruthy();
    expect(within(alert).getByText("The session did not finish")).toBeTruthy();
    expect(alert.textContent).toContain("quota exceeded");
    expect(screen.queryByText("Winning answer")).toBeNull();
  });

  it("Details opens the inspector and Test model asks for the model's row; nothing else happens", async () => {
    const onInspect = vi.fn();
    const onTestModel = vi.fn();
    await renderFailed({ onInspect, onTestModel });
    const alert = screen.getByRole("alert");
    fireEvent.click(within(alert).getByRole("button", { name: "Details" }));
    expect(onInspect).toHaveBeenCalledTimes(1);
    expect(onTestModel).not.toHaveBeenCalled();
    fireEvent.click(within(alert).getByRole("button", { name: "Test model" }));
    expect(onTestModel).toHaveBeenCalledTimes(1);
    expect(onInspect).toHaveBeenCalledTimes(1);
  });

  it("hides Test model when the caller gives no target", async () => {
    await renderFailed({ onInspect: () => undefined });
    const alert = screen.getByRole("alert");
    expect(within(alert).getByRole("button", { name: "Details" })).toBeTruthy();
    expect(within(alert).queryByRole("button", { name: "Test model" })).toBeNull();
  });

  it("speaks Turkish", async () => {
    await renderFailed({ locale: "tr", onInspect: () => undefined, onTestModel: () => undefined });
    const alert = screen.getByRole("alert");
    expect(within(alert).getByRole("button", { name: "Ayrıntılar" })).toBeTruthy();
    expect(within(alert).getByRole("button", { name: "Modeli test et" })).toBeTruthy();
  });
});
