// @vitest-environment jsdom
// Risk A (ui-ux-v3 §4.6): the "Technical detail" of a failure shows and copies only text that went through
// `redactText` with the keys in use. A provider body that reflects a key never reaches the screen or the clipboard.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runCouncil } from "@/core/engine";
import { createMockModel } from "@/core/mockModel";
import type { CouncilEvent, ModelClient } from "@/core/types";
import type { SessionRecord } from "@/storage/db";
import { testConfig } from "@/testing/testConfig";
import { TECHNICAL_LIMIT, technicalText } from "./failureText";
import { ResultScreen } from "./ResultScreen";
import { buildResultView } from "./resultView";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

// A key the pattern list does not know, so only the vault's own list can catch it.
const KEY = "zz-fake-vault-key-0123456789";

async function failedRecord(message: string): Promise<SessionRecord> {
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

async function renderFailed(message: string, secrets?: () => readonly string[], locale: "en" | "tr" = "en") {
  const record = await failedRecord(message);
  const view = buildResultView(record.events);
  render(
    <ResultScreen
      locale={locale}
      view={view}
      record={record}
      onSummarize={async () => ({ ok: false, reason: "x" })}
      onNew={() => undefined}
      seatNames={["m-a", "m-b", "m-c"]}
      {...(secrets ? { secrets } : {})}
    />,
  );
  return view;
}

function mockClipboard() {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(globalThis.navigator, "clipboard", { value: { writeText }, configurable: true });
  return writeText;
}

describe("Technical detail of a failed session", () => {
  it("is closed by default, then shows the status and the logged messages in a box", async () => {
    await renderFailed("HTTP 400: The model `evren/gone` does not exist");
    const details = screen.getByText("Technical detail").closest("details") as HTMLDetailsElement;
    expect(details.open).toBe(false);
    expect(details.closest('[role="alert"]')).toBeTruthy();
    fireEvent.click(screen.getByText("Technical detail"));
    expect(details.open).toBe(true);
    const box = details.querySelector("pre.result-tech__box") as HTMLElement;
    expect(box.textContent).toContain("status: HTTP 400");
    expect(box.textContent).toContain("seat: 2");
    expect(box.textContent).toContain("phase: answer · round 1");
    expect(box.textContent).toContain("The model `evren/gone` does not exist");
    // The session line repeated the call's message: it is not printed twice.
    expect(box.textContent?.match(/does not exist/g)).toHaveLength(1);
  });

  it("shows [REDACTED] on screen and copies [REDACTED] when a 400 body reflects the key", async () => {
    const writeText = mockClipboard();
    await renderFailed(`HTTP 400: Incorrect API key provided: ${KEY}. Check the key and try again.`, () => [KEY]);
    fireEvent.click(screen.getByText("Technical detail"));
    const details = screen.getByText("Technical detail").closest("details") as HTMLElement;
    const box = details.querySelector("pre.result-tech__box") as HTMLElement;
    expect(box.textContent).toContain("[REDACTED]");
    expect(box.textContent).not.toContain(KEY);
    // The sentence above the box and the page as a whole stay free of the key too.
    expect(document.body.textContent).not.toContain(KEY);

    fireEvent.click(within(details).getByRole("button", { name: "Copy" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const copied = writeText.mock.calls[0]?.[0] as string;
    expect(copied).toContain("[REDACTED]");
    expect(copied).not.toContain(KEY);
    // What is copied is what is shown.
    expect(copied).toBe(box.textContent);
    await waitFor(() => expect(within(details).getByRole("status").textContent).toBe("Copied"));
  });

  it("redacts a key in the session's own message as well, and a pattern-shaped token without any vault key", async () => {
    const view = await renderFailed("HTTP 401: bad token sk-ant-api03-ABCDEFGHIJKLMNOPQRSTUV");
    const text = technicalText(view, []);
    expect(text).toContain("[REDACTED]");
    expect(text).not.toContain("ABCDEFGHIJKLMNOPQRSTUV");
    const later = technicalText({ ...view, failure: { code: "x", message: `see ${KEY}` } }, [KEY]);
    expect(later).toContain("session x: see [REDACTED]");
    expect(later).not.toContain(KEY);
  });

  it("cuts the text at 2 KB, and a key that straddles the cut is gone before it", async () => {
    const view = await renderFailed(`HTTP 400: ${"x".repeat(2030)}${KEY}${"y".repeat(3000)}`);
    const text = technicalText(view, [KEY]);
    expect(text.length).toBeLessThanOrEqual(TECHNICAL_LIMIT);
    expect(text.endsWith("…")).toBe(true);
    expect(text).not.toContain("zz-fake");
    expect(text).not.toContain("0123456789");
    // A short text is left as it is.
    const short = technicalText({ ...view, failedCall: view.failedCall && { ...view.failedCall, message: "short" }, failure: null }, []);
    expect(short.endsWith("…")).toBe(false);
    expect(short).toContain("message: short");
  });

  it("is in Turkish too, and is not offered on a session that finished or was stopped", async () => {
    await renderFailed("HTTP 400: nope", () => [], "tr");
    expect(screen.getByText("Teknik ayrıntı")).toBeTruthy();
    fireEvent.click(screen.getByText("Teknik ayrıntı"));
    expect(screen.getByRole("button", { name: "Kopyala" })).toBeTruthy();
    cleanup();

    const stopped = await runCouncil({ question: "Pick one.", agentCount: 3, rounds: 2, seed: 3, hakemProfileId: null }, createMockModel(3));
    const record: SessionRecord = { sid: "S1", createdAt: 1, question: "Pick one.", status: "completed", winnerSeat: null, config: testConfig(), events: stopped.events, lazy: {} };
    render(<ResultScreen locale="en" view={buildResultView(record.events)} record={record} onSummarize={async () => ({ ok: false, reason: "x" })} onNew={() => undefined} />);
    expect(screen.queryByText("Technical detail")).toBeNull();
  });
});
