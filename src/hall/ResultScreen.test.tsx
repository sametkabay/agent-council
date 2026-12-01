// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runCouncil } from "@/core/engine";
import { createMockModel } from "@/core/mockModel";
import type { SessionRecord } from "@/storage/db";
import { installDialogPolyfill } from "@/testing/domHelpers";
import { testConfig } from "@/testing/testConfig";
import { ResultScreen } from "./ResultScreen";
import { buildResultView } from "./resultView";

beforeEach(() => {
  installDialogPolyfill();
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(cleanup);

async function finished(): Promise<SessionRecord> {
  const result = await runCouncil({ question: "Should a small city close its main street to cars?", seed: 4, agentCount: 3, rounds: 2, hakemProfileId: null }, createMockModel(4));
  return { sid: "R1", createdAt: Date.now(), question: "Should a small city close its main street to cars?", status: "completed", winnerSeat: result.winnerSeat, config: testConfig(), events: result.events, lazy: {} };
}

async function renderResult(locale: "en" | "tr" = "en") {
  const record = await finished();
  const view = buildResultView(record.events);
  const { container } = render(
    <ResultScreen locale={locale} view={view} record={record} onSummarize={async () => ({ ok: false, reason: "x" })} onNew={() => undefined} onInspect={() => undefined} onExport={() => undefined} seatNames={["model-a", "model-b", "model-c"]} />,
  );
  return { view, container };
}

describe("a finished session on the result screen (ui-ux-v3 §4.5)", () => {
  it("says what the session was: question, agents and rounds", async () => {
    await renderResult();
    expect(screen.getByRole("heading", { name: "Should a small city close its main street to cars?" })).toBeTruthy();
    expect(screen.getByText(/^3 agents · 2 rounds/)).toBeTruthy();
  });

  it("lines the seats up on a podium in ranking order, the winner first with a crown and the card's own names", async () => {
    const { view } = await renderResult();
    const podium = screen.getByRole("list", { name: "Podium" });
    const seats = [...podium.querySelectorAll<HTMLElement>("li")];
    expect(seats).toHaveLength(3);
    const order = [view.winner, ...view.others].map((answer) => ["Amber", "Birch", "Cedar"][answer!.seat]);
    // The name is read with its glyph ("● Amber"): the glyph is there for the screen reader, the colour is never alone.
    expect(seats.map((item) => item.querySelector(".podium__name")?.textContent?.replace(/^\S\s/, "").trim())).toEqual(order);
    expect(seats[0]!.getAttribute("data-winner")).toBe("true");
    expect(seats[0]!.querySelector("svg.podium__crown")).toBeTruthy();
    expect(seats[0]!.textContent).toContain("#1 · 8.5");
    expect(seats[1]!.getAttribute("data-winner")).toBeNull();
    // The model sits under the name, as on the cards.
    expect(seats[0]!.querySelector(".podium__model")?.textContent).toMatch(/^model-[abc]$/);
  });

  it("explains the win in plain words: no median, Borda or seat in the text, only in the hint", async () => {
    const { container } = await renderResult();
    const winner = screen.getByRole("region", { name: "Winning answer" });
    const why = winner.querySelector(".why") as HTMLElement;
    expect(why.textContent).toContain("Why it won: It got the highest score (8.5).");
    expect(container.textContent).not.toMatch(/median|Borda|seat/i);
    fireEvent.click(within(why).getByRole("button", { name: "What do these words mean?" }));
    expect(await screen.findByText(/Ranking score \(Borda\)/)).toBeTruthy();
  });

  it("What changed is shut, its summary line shows, and it opens to the diff and the notes it took in", async () => {
    await renderResult();
    const changes = document.querySelector("details.result-changes") as HTMLDetailsElement;
    expect(changes.open).toBe(false);
    expect(within(changes).getByText("What changed")).toBeTruthy();
    // Seed 4: four notes taken in, none accepted outright. The summary counts out of the same four the list shows (AGE-182).
    expect(within(changes).getByText("+3 / −0 words · 0 of 4 notes accepted")).toBeTruthy();
    fireEvent.click(changes.querySelector("summary") as HTMLElement);
    changes.open = true;
    expect(within(changes).getByRole("region", { name: "Draft and revised answer, compared" })).toBeTruthy();
    expect(within(changes).getByText("Notes it took in")).toBeTruthy();
    expect(changes.querySelectorAll(".result-notes > li")).toHaveLength(4);
  });
  it("the other answers are buttons with a chevron and Read, and open on a press", async () => {
    await renderResult();
    const section = screen.getByRole("heading", { name: "Other answers" }).closest("section") as HTMLElement;
    const heads = within(section).getAllByRole("button", { expanded: false });
    expect(heads).toHaveLength(2);
    for (const head of heads) {
      expect(head.querySelector("svg.answer-row__chevron")).toBeTruthy();
      expect(head.textContent).toContain("Read");
    }
    expect(heads[0]!.textContent).toMatch(/^#2/);
    const body = document.getElementById(heads[0]!.getAttribute("aria-controls") as string) as HTMLElement;
    expect(body.hidden).toBe(true);
    fireEvent.click(heads[0]!);
    expect(heads[0]!.getAttribute("aria-expanded")).toBe("true");
    expect(body.hidden).toBe(false);
    fireEvent.click(heads[0]!);
    expect(body.hidden).toBe(true);
  });

  it("pressing a seat on the podium opens its answer and brings it into view", async () => {
    await renderResult();
    const podium = screen.getByRole("list", { name: "Podium" });
    const second = podium.querySelectorAll("li")[1]!.querySelector("button") as HTMLElement;
    fireEvent.click(second);
    const section = screen.getByRole("heading", { name: "Other answers" }).closest("section") as HTMLElement;
    expect(within(section).getAllByRole("button", { expanded: true })).toHaveLength(1);
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
  });

  it("keeps New session first, then the process and the export", async () => {
    await renderResult();
    const actions = document.querySelector(".result-actions") as HTMLElement;
    expect([...actions.querySelectorAll("button")].map((button) => button.textContent)).toEqual(["Start another session", "Inspect the process", "Export JSON"]);
  });

  it("speaks Turkish with the Turkish names", async () => {
    await renderResult("tr");
    const podium = screen.getByRole("list", { name: "Kürsü" });
    expect(podium.textContent).toMatch(/Kehribar|Huş|Sedir/);
    expect(screen.getByText(/^3 ajan · 2 tur/)).toBeTruthy();
    expect(screen.getByText(/En yüksek puanı aldı \(8,5\)\./)).toBeTruthy();
    expect(screen.getByText("Ne değişti")).toBeTruthy();
  });
});
