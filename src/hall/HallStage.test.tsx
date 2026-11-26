import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { runCouncil } from "@/core/engine";
import { createMockModel } from "@/core/mockModel";
import type { CouncilEvent } from "@/core/types";
import type { Locale } from "@/i18n";
import { HallStage, type HallStageProps } from "./HallStage.tsx";
import { noteText, numberFormat, seatName, seatStateText } from "./hallText.ts";
import type { HallLayout } from "./geometry.ts";
import { initialStage, reduceAll, reduceStage, type StageState } from "./stage.ts";
import type { Speed } from "./tokens.ts";
import { translate } from "@/i18n";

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

function render(state: StageState, extra: Partial<HallStageProps> = {}): string {
  return renderToStaticMarkup(
    <HallStage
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

describe("hall stage markup", () => {
  it("keeps the scene out of the accessibility tree and the seats in it", () => {
    const html = render(initialStage(3));
    expect(html).toContain('<svg class="hs-svg"');
    expect(html).toMatch(/<svg[^>]*aria-hidden="true"[^>]*focusable="false"/);
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('aria-label="Council members"');
    const labels = [...html.matchAll(/class="hs-seat-btn"[^>]*aria-label="([^"]+)"/g)].map((m) => m[1]);
    expect(labels).toEqual([
      "Seat 1, ● Claude, waiting",
      "Seat 2, ▲ GPT, waiting",
      "Seat 3, ■ Gemini, waiting",
    ]);
    // Seat buttons come in clockwise order, one per seat, each reachable by keyboard.
    expect(count(html, 'class="hs-seat-btn"')).toBe(3);
    expect(html).not.toContain("tabindex");
    expect(html).toContain('aria-expanded="false"');
  });

  it("speaks Turkish and writes glyph plus name, not colour alone", () => {
    const html = render(initialStage(2), { locale: "tr", seatNames: ["Claude", ""] });
    expect(html).toContain('aria-label="Kurul üyeleri"');
    expect(html).toContain("Koltuk 1, ● Claude, bekliyor");
    expect(html).toContain("Koltuk 2, ▲ Koltuk 2, bekliyor");
    expect(html).toContain("Hakem yok");
  });

  it("falls back to the seat number for an empty model name", () => {
    const t = (key: Parameters<typeof translate>[1], vars?: Record<string, string | number>) => translate("en", key, vars);
    expect(seatName(["", "  ", "GPT"], 0, t)).toBe("Seat 1");
    expect(seatName(["", "  ", "GPT"], 1, t)).toBe("Seat 2");
    expect(seatName(["", "  ", "GPT"], 2, t)).toBe("GPT");
  });

  it("uses the wide table with chips, and the half-arc without them", () => {
    const wide = render(initialStage(4), { layout: "wide" });
    const arc = render(initialStage(4), { layout: "arc" });
    expect(wide).toContain('data-layout="wide"');
    expect(wide).toContain('viewBox="0 0 960 660"');
    expect(count(wide, 'class="hs-chip"')).toBe(4);
    expect(arc).toContain('data-layout="arc"');
    expect(arc).toContain('viewBox="0 0 360 300"');
    expect(count(arc, 'class="hs-chip"')).toBe(0);
    // The cards carry the names on mobile.
    expect(count(arc, 'class="hs-card"')).toBe(4);
  });

  it("works for every seat count in both layouts and both themes' locales", () => {
    for (const seats of [2, 3, 4, 5, 6]) {
      for (const layout of ["wide", "arc"] as HallLayout[]) {
        for (const locale of ["en", "tr"] as Locale[]) {
          const html = render(initialStage(seats), { layout, locale });
          expect(count(html, 'class="hs-seat-btn"')).toBe(seats);
          expect(count(html, "hs-paper")).toBe(seats);
        }
      }
    }
  });

  it("shows the referee as a name, or as no referee", () => {
    expect(render(initialStage(3), { refereeName: "gpt-judge" })).toContain("Referee · gpt-judge");
    expect(render(initialStage(3), { refereeName: null })).toContain("No referee");
    expect(render(initialStage(3), { refereeName: null })).toContain('data-present="false"');
  });

  it("does not say 'no referee' while the setup form has not decided", () => {
    const html = render(initialStage(3), { refereeName: null, refereePending: true });
    expect(html).toContain("Referee not chosen");
    expect(html).not.toContain("No referee");
    expect(render(initialStage(3), { refereeName: null, refereePending: true, locale: "tr" })).toContain("Hakem seçilmedi");
  });

  it("a referee without a known model reads as the plain role, not 'Hakem · Hakem'", () => {
    const html = render(initialStage(3), { refereeName: null, locale: "tr", state: { ...initialStage(3), referee: "writing" } });
    expect(html).not.toContain("Hakem · Hakem");
    expect(html).toContain("Hakem");
  });

  it("draws the pen while a seat writes, and only at 1×", async () => {
    const events = await log();
    const writing = stateAt(events, 3, (e) => e.type === "phase.started" && e.phase === "answer");
    expect(count(render(writing), 'class="hs-pen"')).toBe(3);
    expect(count(render(writing, { speed: "2x" as Speed }), 'class="hs-pen"')).toBe(0);
    expect(count(render(writing, { speed: "instant" as Speed }), 'class="hs-pen"')).toBe(0);
    expect(render(writing)).toContain("Answer · writing…");
    expect(render(writing)).toContain('data-phase="answer"');
  });

  it("with reduced motion: no pen, no flight props, static labels", async () => {
    const events = await log();
    const writing = stateAt(events, 3, (e) => e.type === "phase.started" && e.phase === "answer");
    const html = render(writing, { reduced: true });
    expect(html).toContain('data-reduced="true"');
    expect(count(html, 'class="hs-pen"')).toBe(0);
    expect(html).toContain("Answer · writing…");
    // A reduced paper starts invisible in place and fades in: it never carries a fly-in offset.
    const papers = [...html.matchAll(/<g class="hs-paper"[^>]*style="([^"]*)"/g)].map((m) => m[1] ?? "");
    expect(papers).toHaveLength(3);
    for (const style of papers) expect(style).toContain("opacity:0");
    const dealt = stateAt(events, 3, (e) => e.type === "phase.started" && e.phase === "critique");
    const dealtHtml = render(dealt, { reduced: true });
    const hands = [...dealtHtml.matchAll(/<g class="hs-hand"[^>]*style="([^"]*)"/g)].map((m) => m[1] ?? "");
    expect(hands).toHaveLength(3);
    for (const style of hands) expect(style).toContain("opacity:0");
  });

  it("one deck per seat while dealing: ×N−1, a scan label and shuffled letters", async () => {
    const events = await log(4);
    const dealt = stateAt(events, 4, (e) => e.type === "phase.started" && e.phase === "critique");
    const html = render(dealt);
    expect(count(html, 'class="hs-hand"')).toBe(4);
    expect(count(html, "×3")).toBe(4);
    expect(html).toContain("reading (0/3)");
    expect(html).toContain("shuffled");
    expect(html).toContain("hs-deck-labels");
    expect(html).toMatch(/>A<\/span>.*>B<\/span>.*>C<\/span>.*>D<\/span>/);
  });

  it("announces the round on a banner but the banner itself stays out of the tree", async () => {
    const events = await log();
    const html = render(stateAt(events, 3, (e) => e.type === "phase.started" && e.phase === "answer"));
    expect(html).toMatch(/class="hs-banner" aria-hidden="true"/);
    expect(html).toContain("Round 1/2");
    const revising = render(stateAt(events, 3, (e) => e.type === "phase.started" && e.phase === "revise"));
    expect(revising).toContain("Council moves to round 2");
  });

  it("marks seals, scores (decimal comma in Turkish) and the winner twin at the end", async () => {
    const events = await log(3, 2, 4);
    const state = reduceAll(events, 3);
    const html = render(state);
    expect(html).toContain('class="hs-twin"');
    expect(html).toContain("Standing");
    expect(count(html, 'class="hs-score"')).toBe(3);
    const tr = render(state, { locale: "tr" });
    expect(tr).toContain("Sıralama");
    const medians = state.seats.map((seat) => seat.score);
    const fractional = medians.find((value) => value !== null && !Number.isInteger(value));
    if (fractional !== undefined && fractional !== null) {
      expect(tr).toContain(numberFormat("tr").format(fractional));
      expect(numberFormat("tr").format(fractional)).toContain(",");
    }
    // The winner's paper is handed over to the twin, so the scene's copy is hidden.
    const hidden = [...html.matchAll(/<g class="hs-paper" data-seat="(\d)"[^>]*style="([^"]*)"/g)];
    const winnerStyle = hidden.find((m) => Number(m[1]) === state.winnerSeat)?.[2] ?? "";
    expect(winnerStyle).toContain("opacity:0");
  });

  it("shows a failed seat with text, a seal and a dashed ring, not just a colour", async () => {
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
    expect(html).toContain("▲ GPT");
    expect(html).toContain("failed");
    expect(html).toContain('stroke-dasharray="6 4"');
  });

  it("offers skip only while a session is running", async () => {
    const events = await log();
    const running = stateAt(events, 3, (e) => e.type === "phase.started" && e.phase === "answer");
    expect(render(running, { onSkip: () => undefined })).toContain("Skip animation");
    expect(render(initialStage(3), { onSkip: () => undefined })).not.toContain("Skip animation");
    expect(render(running, { calls: 7, demo: true })).toContain("7 model calls");
    expect(render(running, { demo: true })).toContain("Demo");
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
    expect(seatStateText({ ...base, status: "writing", kind: "revision" }, t)).toBe("Revision · writing…");
    expect(seatStateText({ ...base, status: "reading", read: { k: 1, m: 4 } }, t)).toBe("reading (1/4)");
    expect(seatStateText({ ...base, status: "done", kind: "critique", read: { k: 2, m: 2 } }, t)).toBe("read (2/2)");
    expect(seatStateText({ ...base, status: "done", kind: "answer" }, t)).toBe("Answer · done");
    expect(seatStateText({ ...base, failed: true }, t)).toBe("failed");
    expect(seatStateText({ ...base, status: "writing", retry: 2 }, t)).toBe("retry 2");
    expect(seatStateText({ ...base, status: "failed" }, t)).toBe("failed");
  });
});
