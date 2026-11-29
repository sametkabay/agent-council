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

/** Seat 1 gives up with `message` while it writes its first answer; seats 0 and 2 finish theirs. */
async function failedRecord(message = "quota exceeded"): Promise<SessionRecord> {
  const broken: ModelClient = {
    async complete(request) {
      if (request.seat === 1) throw new Error(message);
      return createMockModel(3).complete(request);
    },
  };
  const error = await runCouncil({ question: "Pick one.", agentCount: 3, rounds: 2, seed: 3, hakemProfileId: null }, broken).catch(
    (failure: unknown) => failure as { events: CouncilEvent[] },
  );
  return { sid: "F1", createdAt: 1, question: "Pick one.", status: "failed", winnerSeat: null, config: testConfig(), events: error.events, lazy: {} };
}

async function renderFailed(props: { onInspect?: () => void; onTestModel?: () => void; onNew?: () => void; locale?: "en" | "tr"; message?: string }) {
  const record = await failedRecord(props.message);
  const { message: _message, onNew, ...rest } = props;
  render(
    <ResultScreen
      locale={props.locale ?? "en"}
      view={buildResultView(record.events)}
      record={record}
      onSummarize={async () => ({ ok: false, reason: "x" })}
      onNew={onNew ?? (() => undefined)}
      seatNames={["m-a", "m-b", "m-c"]}
      {...rest}
    />,
  );
}

describe("failed session on the result screen", () => {
  it("is a danger banner that announces itself, in plain words, with no call id", async () => {
    await renderFailed({ onInspect: () => undefined, onTestModel: () => undefined });
    const alert = screen.getByRole("alert");
    expect(alert.classList.contains("banner--danger")).toBe(true);
    expect(alert.querySelector("svg.banner__icon")).toBeTruthy();
    expect(within(alert).getByText("The session did not finish")).toBeTruthy();
    // Whose call it was, in the card's own name and the model, and what went wrong.
    expect(within(alert).getByText("Birch · m-b did not respond: unexpected error.")).toBeTruthy();
    expect(within(alert).getByText("Answer · Round 1")).toBeTruthy();
    // The call id is for the closed Technical detail only, never the plain words.
    expect(alert.querySelector(".result-failed__line")?.textContent).not.toMatch(/answer\.\d+\.\d+/);
    expect(alert.querySelector(".result-failed__where")?.textContent).not.toMatch(/answer\.\d+\.\d+/);
    expect(screen.queryByText("Winning answer")).toBeNull();
  });

  it("says what a status code means, and keeps the code beside it", async () => {
    await renderFailed({ message: "HTTP 400: The model `evren/gone` does not exist" });
    expect(screen.getByText("Birch · m-b did not respond: model not found (HTTP 400).")).toBeTruthy();
    cleanup();
    await renderFailed({ message: "HTTP 429: slow down" });
    expect(screen.getByText("Birch · m-b did not respond: rate limited (HTTP 429).")).toBeTruthy();
    cleanup();
    await renderFailed({ message: "Network or CORS error" });
    expect(screen.getByText("Birch · m-b did not respond: could not connect.")).toBeTruthy();
  });

  it("Fix the model is the primary action, Open the call and New session sit beside it", async () => {
    const onInspect = vi.fn();
    const onTestModel = vi.fn();
    const onNew = vi.fn();
    await renderFailed({ onInspect, onTestModel, onNew });
    const alert = screen.getByRole("alert");
    const fix = within(alert).getByRole("button", { name: "Fix the model" });
    expect(fix.classList.contains("btn--primary")).toBe(true);
    fireEvent.click(fix);
    expect(onTestModel).toHaveBeenCalledTimes(1);
    expect(onInspect).not.toHaveBeenCalled();
    fireEvent.click(within(alert).getByRole("button", { name: "Open the call" }));
    expect(onInspect).toHaveBeenCalledTimes(1);
    fireEvent.click(within(alert).getByRole("button", { name: "Start another session" }));
    expect(onNew).toHaveBeenCalledTimes(1);
    expect(onTestModel).toHaveBeenCalledTimes(1);
  });

  it("hides Fix the model when the caller gives no target, and New session takes the lead", async () => {
    await renderFailed({ onInspect: () => undefined });
    const alert = screen.getByRole("alert");
    expect(within(alert).getByRole("button", { name: "Open the call" })).toBeTruthy();
    expect(within(alert).queryByRole("button", { name: "Fix the model" })).toBeNull();
    expect(within(alert).getByRole("button", { name: "Start another session" }).classList.contains("btn--primary")).toBe(true);
  });

  it("shows what finished: the failed seat is marked, the others are done, and the answers can be read (not scored)", async () => {
    await renderFailed({ onInspect: () => undefined, onTestModel: () => undefined });
    const podium = screen.getByRole("list", { name: "Podium · not scored" });
    const seats = [...podium.querySelectorAll<HTMLElement>("li")];
    expect(seats).toHaveLength(3);
    expect(seats[0]!.textContent).toContain("Amber");
    expect(seats[0]!.textContent).toContain("Done");
    expect(seats[1]!.textContent).toContain("Birch");
    expect(seats[1]!.textContent).toContain("Error");
    expect(seats[1]!.querySelector(".podium__alert")?.textContent).toBe("!");
    // The failed seat has no answer to go to; the seats that finished do.
    expect(within(seats[1]!).queryByRole("button")).toBeNull();
    expect(within(seats[0]!).getByRole("button")).toBeTruthy();
    const list = screen.getByRole("region", { name: "Finished answers (2/3) · not scored" });
    const rows = [...list.querySelectorAll<HTMLElement>(".answer-row")];
    expect(rows).toHaveLength(2);
    const head = within(rows[0]!).getByRole("button", { expanded: false });
    fireEvent.click(head);
    expect(head.getAttribute("aria-expanded")).toBe("true");
    expect(rows[0]!.querySelector<HTMLElement>(".answer-row__body")!.hidden).toBe(false);
  });

  it("speaks Turkish", async () => {
    await renderFailed({ locale: "tr", onInspect: () => undefined, onTestModel: () => undefined, message: "HTTP 401: nope" });
    const alert = screen.getByRole("alert");
    expect(within(alert).getByText("Oturum tamamlanamadı")).toBeTruthy();
    expect(within(alert).getByText("Huş · m-b yanıt vermedi: anahtar reddedildi (HTTP 401).")).toBeTruthy();
    expect(within(alert).getByRole("button", { name: "Modeli düzelt" })).toBeTruthy();
    expect(within(alert).getByRole("button", { name: "Çağrıyı aç" })).toBeTruthy();
    expect(screen.getByRole("list", { name: "Kürsü · puanlanmadı" })).toBeTruthy();
  });
});
