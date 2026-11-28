import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { runCouncil } from "@/core/engine";
import { createMockModel } from "@/core/mockModel";
import type { CouncilEvent } from "@/core/types";
import type { Locale } from "@/i18n";
import { translate } from "@/i18n";
import { CouncilStage, type CouncilStageProps } from "./CouncilStage.tsx";
import { noteText, numberFormat, seatName, seatReadDetail, seatStateText } from "./hallText.ts";
import type { HallLayout } from "./geometry.ts";
import { initialStage, reduceAll, reduceStage, type StageState } from "./stage.ts";
import type { Speed } from "./tokens.ts";

async function log(count = 3, rounds = 2, seed = 4): Promise<CouncilEvent[]> {
  const result = await runCouncil(
    { question: "Pick one.", agentCount: count, rounds, seed, hakemProfileId: null },
    createMockModel(seed),
  );
  return result.events;
}

function stateAt(events: readonly CouncilEvent[], count: number, stop: (event: CouncilEvent) => boolean): StageState {
  let state = initialStage(count);
  for (const event of events) {
    state = reduceStage(state, event);
    if (stop(event)) return state;
  }
  throw new Error("never reached");
}

function render(state: StageState, extra: Partial<CouncilStageProps> = {}): string {
  return renderToStaticMarkup(
    <CouncilStage
      state={state}
      speed="1x"
      reduced={false}
      locale="en"
      layout="wide"
      seatNames={["Claude", "GPT", "Gemini", "Llama", "Qwen", "Mistral"]}
      refereeName={null}
      {...extra}
    />,
  );
}

const count = (html: string, needle: string) => html.split(needle).length - 1;

describe("council stage markup", () => {
  it("is real HTML: the seats are a labelled list, the status is a polite live region", () => {
    const html = render(initialStage(3));
    expect(html).not.toContain("<svg class=\"hs-svg\"");
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('aria-label="Council members"');
    const labels = [...html.matchAll(/role="img" aria-label="([^"]+)"/g)].map((m) => m[1]);
    expect(labels).toEqual(["Seat 1, ● Claude, Waiting", "Seat 2, ▲ GPT, Waiting", "Seat 3, ■ Gemini, Waiting"]);
    // Without a seat handler the avatars are not buttons: nothing on the stage is a dead control.
    expect(html).not.toContain("<button");
  });

  it("with a seat handler the avatars are buttons, in clockwise order, each reachable by keyboard", () => {
    const html = render(initialStage(3), { onSeat: () => undefined });
    const labels = [...html.matchAll(/<button type="button" class="cs-avatar" aria-label="([^"]+)"/g)].map((m) => m[1]);
    expect(labels).toEqual(["Seat 1, ● Claude, Waiting", "Seat 2, ▲ GPT, Waiting", "Seat 3, ■ Gemini, Waiting"]);
    expect(html).not.toContain("tabindex");
    expect(html).toContain('title="Open this seat in the inspector"');
  });

  it("speaks Turkish and writes glyph plus name, not colour alone", () => {
    const html = render(initialStage(2), { locale: "tr", seatNames: ["Claude", ""] });
    expect(html).toContain('aria-label="Kurul üyeleri"');
    expect(html).toContain("Koltuk 1, ● Claude, Bekliyor");
    expect(html).toContain("Koltuk 2, ▲ Koltuk 2, Bekliyor");
    expect(html).toContain("Hakem yok");
  });

  it("falls back to the seat number for an empty model name", () => {
    const t = (key: Parameters<typeof translate>[1], vars?: Record<string, string | number>) => translate("en", key, vars);
    expect(seatName(["", "  ", "GPT"], 0, t)).toBe("Seat 1");
    expect(seatName(["", "  ", "GPT"], 1, t)).toBe("Seat 2");
    expect(seatName(["", "  ", "GPT"], 2, t)).toBe("GPT");
  });

  it("uses the wide table with the stage box reserved, and the list layout without a table", () => {
    const wide = render(initialStage(4), { layout: "wide" });
    const list = render(initialStage(4), { layout: "arc" });
    expect(wide).toContain('data-layout="wide"');
    expect(wide).toContain("aspect-ratio:960 / 660");
    expect(count(wide, 'class="cs-chip"')).toBe(4);
    expect(list).toContain('data-layout="arc"');
    expect(list).not.toContain("aspect-ratio");
    // Every seat has an idea card in both layouts, so the names are not the only thing on a phone.
    expect(count(wide, 'class="cs-card"')).toBe(4);
    expect(count(list, 'class="cs-card"')).toBe(4);
  });

  it("works for every seat count in both layouts and both languages", () => {
    for (const seats of [2, 3, 4, 5, 6]) {
      for (const layout of ["wide", "arc"] as HallLayout[]) {
        for (const locale of ["en", "tr"] as Locale[]) {
          const html = render(initialStage(seats), { layout, locale });
          expect(count(html, 'class="cs-seat"')).toBe(seats);
          expect(count(html, 'class="cs-card"')).toBe(seats);
          expect(html).toContain(`data-count="${seats}"`);
        }
      }
    }
  });

  it("puts every card at an offset from its seat, in stage-width units", () => {
    const html = render(initialStage(3));
    const offsets = [...html.matchAll(/--dx:(-?[\d.]+);--dy:(-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
    expect(offsets).toHaveLength(3);
    // Seat 1 sits on the right of the table, its card to the left of it; seat 3 the other way round.
    expect(offsets[0]![0]).toBeLessThan(0);
    expect(offsets[2]![0]).toBeGreaterThan(0);
  });

  it("shows the referee as a name, or as no referee", () => {
    expect(render(initialStage(3), { refereeName: "gpt-judge" })).toContain("Referee · gpt-judge");
    expect(render(initialStage(3), { refereeName: null })).toContain("No referee");
    expect(render(initialStage(3), { refereeName: null })).toContain('data-present="false"');
  });

  it("does not say 'no referee' while the composer has not decided", () => {
    const html = render(initialStage(3), { refereeName: null, refereePending: true });
    expect(html).toContain("Referee not chosen");
    expect(html).not.toContain("No referee");
    expect(render(initialStage(3), { refereeName: null, refereePending: true, locale: "tr" })).toContain("Hakem seçilmedi");
  });

  it("a session without a referee still says 'No referee' at the end of the replay (AGE-128)", async () => {
    const events = await log();
    expect(events.some((e) => e.type === "referee.summary.skipped" && e.data.reason === "no_model")).toBe(true);
    const end = reduceAll(events);
    expect(end.referee).toBe("none");
    expect(render(end)).toContain("No referee");
    expect(render(end)).not.toContain(">Referee<");
    expect(render(end, { locale: "tr" })).toContain("Hakem yok");
  });

  it("a referee without a known model reads as the plain role, not 'Hakem · Hakem'", () => {
    const html = render(initialStage(3), { refereeName: null, locale: "tr", state: { ...initialStage(3), referee: "writing" } });
    expect(html).not.toContain("Hakem · Hakem");
    expect(html).toContain("Hakem");
  });

  it("a writing seat shows a thinking card with placeholder lines and the state in words", async () => {
    const events = await log();
    const writing = stateAt(events, 3, (e) => e.type === "phase.started" && e.phase === "answer");
    const html = render(writing);
    expect(count(html, 'data-state="thinking"')).toBe(3);
    expect(count(html, "Thinking")).toBeGreaterThanOrEqual(3);
    expect(count(html, 'class="cs-card-lines"')).toBe(3);
    expect(html).toContain("Writing");
    expect(html).toContain('data-phase="answer"');
  });

  it("motion follows the speed: 1× plays at full, 2× twice as fast, instant almost not at all", async () => {
    const events = await log();
    const writing = stateAt(events, 3, (e) => e.type === "phase.started" && e.phase === "answer");
    expect(render(writing, { speed: "1x" as Speed })).toContain("--cs-scale:1");
    expect(render(writing, { speed: "2x" as Speed })).toContain("--cs-scale:0.5");
    expect(render(writing, { speed: "instant" as Speed })).toContain("--cs-scale:0.001");
    expect(render(writing, { speed: "instant" as Speed })).toContain('data-speed="instant"');
  });

  it("the live pace stretches the animation, as it stretches the beat queue", async () => {
    const events = await log();
    const writing = stateAt(events, 3, (e) => e.type === "phase.started" && e.phase === "answer");
    expect(render(writing, { pace: 1.25 })).toContain("--cs-scale:1.25");
    expect(render(writing, { pace: 1.25, speed: "2x" as Speed })).toContain("--cs-scale:0.625");
    expect(render(writing, { pace: 1.25, reduced: true })).toContain("--cs-scale:0.001");
  });

  it("with reduced motion: the stage says so and nothing is left to loop", async () => {
    const events = await log();
    const writing = stateAt(events, 3, (e) => e.type === "phase.started" && e.phase === "answer");
    const html = render(writing, { reduced: true });
    expect(html).toContain('data-reduced="true"');
    expect(html).toContain("Writing");
    expect(html).toContain("--cs-scale:0.001");
  });

  it("a reading seat names its progress, and the card holds the answer it had", async () => {
    const events = await log(4);
    const dealt = stateAt(events, 4, (e) => e.type === "phase.started" && e.phase === "critique");
    const html = render(dealt);
    expect(count(html, 'data-state="reading"')).toBe(4);
    expect(html).toContain("Reading");
    expect(html).toContain('title="0 of 3 read"');
  });

  it("a revision card says so and shows its version", async () => {
    const events = await log();
    const state = stateAt(events, 3, (e) => e.type === "revision.submitted");
    const html = render(state);
    expect(html).toContain('data-kind="revision"');
    expect(html).toContain("Revision");
    expect(html).toContain(">v2<");
    // The text is plain: no Markdown marks inside a card.
    expect(html).not.toMatch(/class="cs-card-text"[^>]*>[^<]*\*\*/);
  });

  it("announces the round on a banner but the banner itself stays out of the tree", async () => {
    const events = await log();
    const html = render(stateAt(events, 3, (e) => e.type === "phase.started" && e.phase === "answer"));
    expect(html).toMatch(/class="cs-banner" aria-hidden="true"/);
    expect(html).toContain("Round 1/2");
    const revising = render(stateAt(events, 3, (e) => e.type === "phase.started" && e.phase === "revise"));
    expect(revising).toContain("Council moves to round 2");
    // A finished session (a replay sought to its end) shows no banner over the cards.
    expect(render(reduceAll(events, 3))).not.toContain("cs-banner");
  });

  it("at the end: scores (decimal comma in Turkish), one crowned winner, the rest dimmed", async () => {
    const events = await log(3, 2, 4);
    const state = reduceAll(events, 3);
    const html = render(state);
    expect(count(html, 'class="cs-card-score"')).toBe(3);
    expect(count(html, 'data-winner="true"')).toBe(1);
    expect(count(html, 'data-tone="win"')).toBe(1);
    expect(count(html, 'data-tone="dim"')).toBe(2);
    expect(html).toContain('data-over="true"');
    const tr = render(state, { locale: "tr" });
    const fractional = state.seats.map((seat) => seat.score).find((value) => value !== null && !Number.isInteger(value));
    if (fractional !== undefined && fractional !== null) {
      expect(tr).toContain(numberFormat("tr").format(fractional));
      expect(numberFormat("tr").format(fractional)).toContain(",");
    }
  });

  it("shows a failed seat with text, a dashed card and a state word, not just a colour", async () => {
    const result = await runCouncil(
      { question: "Pick one.", agentCount: 3, rounds: 2, seed: 3, hakemProfileId: null },
      {
        async complete(request) {
          if (request.seat === 1 && request.phase === "answer") throw new Error("quota");
          return createMockModel(3).complete(request);
        },
      },
    ).catch((failure: { events: CouncilEvent[] }) => failure);
    const events = (result as unknown as { events: CouncilEvent[] }).events;
    const state = reduceAll(events, 3);
    const html = render(state);
    expect(html).toContain('data-status="failed"');
    expect(html).toContain('data-state="failed"');
    expect(html).toContain("▲ GPT");
    expect(html).toContain("failed");
  });
});

describe("hall text", () => {
  const t = (key: Parameters<typeof translate>[1], vars?: Record<string, string | number>) => translate("en", key, vars);

  it("turns notes into short announcements, never token text", () => {
    const names = ["Claude", "GPT"];
    expect(noteText({ id: 1, kind: "writing", round: 2 }, names, "en", t)).toBe("Round 2: the council is writing");
    expect(noteText({ id: 2, kind: "winner", seat: 1, median: 7.5 }, names, "tr", (k, v) => translate("tr", k, v))).toBe(
      "Kazanan: ▲ GPT, medyan 7,5",
    );
    expect(noteText({ id: 3, kind: "seatFailed", seat: 0 }, names, "en", t)).toBe("● Claude failed");
    expect(noteText({ id: 4, kind: "sessionFailed" }, names, "en", t)).toBe("The council did not finish");
  });

  it("describes a seat's state in words", () => {
    const base = initialStage(2).seats[0]!;
    expect(seatStateText({ ...base, status: "writing", kind: "revision" }, t)).toBe("Writing");
    expect(seatStateText({ ...base, status: "reading", read: { k: 1, m: 4 } }, t)).toBe("Reading");
    expect(seatStateText({ ...base, status: "done", kind: "critique", read: { k: 2, m: 2 } }, t)).toBe("Reading");
    expect(seatStateText({ ...base, status: "done", kind: "answer" }, t)).toBe("Done");
    expect(seatStateText({ ...base, failed: true }, t)).toBe("Error");
    expect(seatStateText({ ...base, status: "writing", retry: 2 }, t)).toBe("Retrying · 2");
    expect(seatStateText({ ...base, status: "failed" }, t)).toBe("Error");
  });

  it("keeps the reading progress for the tooltip, and none for a seat that reads nothing", () => {
    const base = initialStage(2).seats[0]!;
    expect(seatReadDetail({ ...base, status: "reading", read: { k: 1, m: 4 } }, t)).toBe("1 of 4 read");
    expect(seatReadDetail({ ...base, status: "done", kind: "critique", read: { k: 2, m: 2 } }, t)).toBe("2 of 2 read");
    expect(seatReadDetail({ ...base, status: "reading", read: null }, t)).toBe("");
    expect(seatReadDetail({ ...base, status: "writing" }, t)).toBe("");
  });
});
