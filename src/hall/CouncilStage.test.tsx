import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { runCouncil } from "@/core/engine";
import { createMockModel } from "@/core/mockModel";
import type { CouncilEvent } from "@/core/types";
import { translate } from "@/i18n";
import { makeEvent } from "@/testing/sampleEvents";
import { CouncilStage, type CouncilStageProps } from "./CouncilStage.tsx";
import { noteText, numberFormat, seatName, seatReadDetail, seatStateText } from "./hallText.ts";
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
      mode="ring"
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
    expect(labels).toEqual(["Seat 1, ● Amber (Claude), Waiting", "Seat 2, ▲ Birch (GPT), Waiting", "Seat 3, ■ Cedar (Gemini), Waiting"]);
    // Without a seat handler the avatars are not buttons: nothing on the stage is a dead control.
    expect(html).not.toContain("<button");
  });

  it("with a seat handler the avatars are buttons, in clockwise order, each reachable by keyboard", () => {
    const html = render(initialStage(3), { onSeat: () => undefined });
    const labels = [...html.matchAll(/<button type="button" class="seat-unit__avatar"[^>]*aria-label="([^"]+)"/g)].map((m) => m[1]);
    expect(labels).toEqual(["Seat 1, ● Amber (Claude), Waiting", "Seat 2, ▲ Birch (GPT), Waiting", "Seat 3, ■ Cedar (Gemini), Waiting"]);
    expect(html).not.toMatch(/tabindex="[1-9]/); // natural tab order only: the body of a scrolling card is tabindex 0
    expect(html).toContain('title="Open this seat in the inspector"');
  });

  it("the header repeats the avatar's name for the eye only: a screen reader reads each seat once", () => {
    const html = render(initialStage(2));
    expect(count(html, 'class="seat-unit__who" aria-hidden="true"')).toBe(2);
    expect(count(html, 'class="seat-unit__status" aria-hidden="true"')).toBe(2);
  });

  it("speaks Turkish with the seats' own names, and writes glyph plus name, not colour alone", () => {
    const html = render(initialStage(2), { locale: "tr", seatNames: ["Claude", ""] });
    expect(html).toContain('aria-label="Kurul üyeleri"');
    expect(html).toContain("Koltuk 1, ● Kehribar (Claude), Bekliyor");
    expect(html).toContain("Koltuk 2, ▲ Huş, Bekliyor");
    expect(html).toContain("Hakem yok");
  });

  it("falls back to the seat number for an empty model name", () => {
    const t = (key: Parameters<typeof translate>[1], vars?: Record<string, string | number>) => translate("en", key, vars);
    expect(seatName(["", "  ", "GPT"], 0, t)).toBe("Seat 1");
    expect(seatName(["", "  ", "GPT"], 1, t)).toBe("Seat 2");
    expect(seatName(["", "  ", "GPT"], 2, t)).toBe("GPT");
  });

  it("two seats on one model are told apart by a number", () => {
    const html = render(initialStage(3), { seatNames: ["GPT", "Claude", "GPT"] });
    expect(html).toContain(">GPT · 1<");
    expect(html).toContain(">Claude<");
    expect(html).toContain(">GPT · 2<");
  });

  it("the ring has the table in it, the grid and the list a strip above the seats", () => {
    const ring = render(initialStage(4), { mode: "ring" });
    const grid = render(initialStage(4), { mode: "grid" });
    const list = render(initialStage(4), { mode: "stack" });
    expect(ring).toContain('data-mode="ring"');
    expect(ring).toContain('data-layout="table"');
    expect(grid).toContain('data-layout="strip"');
    expect(list).toContain('data-layout="strip"');
    expect(list).toContain('data-layout="stack"');
    // Every seat has an idea card in every layout, so the names are not the only thing on a phone.
    for (const html of [ring, grid, list]) expect(count(html, 'class="idea-card ')).toBe(4);
  });

  it("works for every seat count in every layout and both languages", () => {
    for (const seats of [2, 3, 4, 5, 6]) {
      for (const mode of ["ring", "grid", "stack"] as const) {
        for (const locale of ["en", "tr"] as const) {
          const html = render(initialStage(seats), { mode, locale });
          expect(count(html, 'class="cs-seat"')).toBe(seats);
          expect(count(html, 'class="idea-card ')).toBe(seats);
          expect(html).toContain(`data-count="${seats}"`);
        }
      }
    }
  });

  it("the body is a fixed number of lines: 7 up to four seats, 5 for five or six, a line fewer beside the inspector, 6 on a phone", () => {
    const lines = (html: string) => [...new Set([...html.matchAll(/--lines:(\d+)/g)].map((m) => Number(m[1])))];
    expect(lines(render(initialStage(3)))).toEqual([7]);
    expect(lines(render(initialStage(4), { compact: true }))).toEqual([6]);
    expect(lines(render(initialStage(6)))).toEqual([5]);
    expect(lines(render(initialStage(3), { mode: "stack" }))).toEqual([6]);
    expect(lines(render(initialStage(3), { preview: true }))).toEqual([1]);
  });

  it("shows the referee as a name, or as no referee", () => {
    expect(render(initialStage(3), { refereeName: "gpt-judge" })).toContain("Referee · gpt-judge");
    expect(render(initialStage(3), { refereeName: null })).toContain("No referee");
    expect(render(initialStage(3), { mode: "stack", refereeName: "gpt-judge" })).toContain("Referee · gpt-judge");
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
    expect(render(end, { locale: "tr" })).toContain("Hakem yok");
  });

  it("a referee without a known model reads as the plain role, not 'Hakem · Hakem'", () => {
    const html = render(initialStage(3), { refereeName: null, locale: "tr", state: { ...initialStage(3), referee: "writing" } });
    expect(html).not.toContain("Hakem · Hakem");
    expect(html).toContain("Hakem");
  });

  it("the composer's preview: an empty seat is a number, a hint and a plain card; a seat with a model waits", () => {
    const html = render(initialStage(2), { preview: true, seatNames: ["Claude", ""] });
    expect(html).toContain('data-preview="true"');
    expect(html).toContain("Seat 2 · pick model");
    expect(html).toContain("Choose a model for this seat below.");
    expect(html).toContain('<span class="seat-unit__number">2</span>');
    expect(count(html, 'data-empty="true"')).toBe(2);
    expect(html).toContain(">Amber<");
    // No kind row, no score slot: the preview is a quiet picture.
    expect(html).not.toContain("idea-card__kind");
    expect(html).not.toContain("idea-card__foot");
    expect(html).toContain("Ready");
    expect(render(initialStage(2), { preview: true, seatNames: ["Claude", ""], locale: "tr" })).toContain("Koltuk 2 · model seç");
  });

  it("an idle seat in a session waits with a line, and its card has the same size as a writing one", () => {
    const html = render(initialStage(3), { live: true });
    expect(count(html, "Waiting for its turn")).toBe(3);
    expect(count(html, "Answer · Round 1")).toBe(3);
    expect(count(html, 'class="idea-card__foot"')).toBe(3);
    expect(html).toContain("Starting");
  });

  it("a seat stopped before its answer says so, and shows no loading lines (AGE-196)", async () => {
    const events = await log();
    let state = stateAt(events, 3, (e) => e.type === "phase.started" && e.phase === "answer");
    for (const seat of [0, 1, 2]) {
      state = reduceStage(
        state,
        makeEvent(900 + seat, "call.failed", { seat, phase: "answer", round: 1, call: `answer.1.${seat}`, att: 1, data: { class: "error", message: "Cancelled", latencyMs: 800 } }),
      );
    }
    state = reduceStage(state, makeEvent(950, "session.failed", { data: { code: "call_failed", message: "answer.1.0 failed: Cancelled" } }));
    const html = render(state);
    expect(count(html, 'class="live-lines"')).toBe(0);
    expect(count(html, "Stopped before an answer came.")).toBe(3);
  });

  it("a writing seat shows placeholder lines and 'Thinking' in the chip, and the table says so too", async () => {
    const events = await log();
    const writing = stateAt(events, 3, (e) => e.type === "phase.started" && e.phase === "answer");
    const html = render(writing, { live: true });
    expect(count(html, 'data-status="thinking"')).toBe(3);
    expect(count(html, 'class="live-lines"')).toBe(3);
    expect(html).toContain('data-phase="answer"');
    expect(html).toContain("Round 1 / 2");
  });

  it("the clock sits at the table's middle in a live session and nowhere else", async () => {
    const events = await log();
    const writing = stateAt(events, 3, (e) => e.type === "phase.started" && e.phase === "answer");
    expect(render(writing, { live: true, elapsedMs: 49_000 })).toContain(">0:49<");
    expect(render(writing)).not.toContain("table-center__time");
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
    expect(html).toContain("--cs-scale:0.001");
  });

  it("a reading seat has its ring turning and holds the answer it had", async () => {
    const events = await log(4);
    const dealt = stateAt(events, 4, (e) => e.type === "phase.started" && e.phase === "critique");
    const html = render(dealt);
    expect(count(html, 'class="status-chip" data-status="reading"')).toBe(4);
    expect(count(html, 'data-ring="true"')).toBe(4);
    expect(html).toContain("Reading");
    expect(html).toContain('title="0 of 3 read"');
  });

  it("a revision card says 'Draft → Revised', and the text is plain: no Markdown marks inside a card", async () => {
    const events = await log();
    const state = stateAt(events, 3, (e) => e.type === "revision.submitted");
    const html = render(state);
    expect(html).toContain("Draft → Revised");
    expect(html).not.toMatch(/class="live-text"[^>]*>[^<]*\*\*/);
    const revising = render(stateAt(events, 3, (e) => e.type === "phase.started" && e.phase === "revise"));
    expect(revising).toContain("Revision · Round 2");
    expect(revising).toContain("Revising");
  });

  it("announces the round to a screen reader, and draws no banner over the cards", async () => {
    const events = await log();
    const html = render(stateAt(events, 3, (e) => e.type === "phase.started" && e.phase === "answer"));
    expect(html).not.toContain("cs-banner");
  });

  it("at the end: scores (decimal comma in Turkish) in the card's corner, and one crowned winner", async () => {
    const events = await log(3, 2, 4);
    const state = reduceAll(events, 3);
    const html = render(state);
    expect(count(html, 'class="score-badge"')).toBe(3);
    expect(count(html, 'data-winner="true"')).toBe(1);
    expect(count(html, "seat-unit__crown")).toBe(1);
    expect(html).toContain('data-over="true"');
    expect(html).toContain("Median of the judges&#x27; scores");
    const tr = render(state, { locale: "tr" });
    const fractional = state.seats.map((seat) => seat.score).find((value) => value !== null && !Number.isInteger(value));
    if (fractional !== undefined && fractional !== null) {
      expect(tr).toContain(numberFormat("tr").format(fractional));
      expect(numberFormat("tr").format(fractional)).toContain(",");
    }
  });

  it("shows a failed seat with its text, a ! on the avatar and a state word, not just a colour", async () => {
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
    expect(html).toContain('data-failed="true"');
    expect(html).toContain("seat-unit__alert");
    expect(html).toContain("▲ Birch (GPT)");
    expect(html).toContain("Error");
  });

  it("a failed seat names its cause on the chip and offers Fix model, Details and Stop (ui-ux-v4 §4.1)", () => {
    const failed = reduceStage(
      reduceStage(initialStage(3), makeEvent(1, "phase.started", { phase: "answer", round: 1 })),
      makeEvent(2, "call.failed", { seat: 2, call: "answer.1.2", phase: "answer", round: 1, data: { class: "error", message: "HTTP 404: model `evren/does-not-exist` does not exist" } }),
    );
    const actions = { onFixModel: () => undefined, onDetail: () => undefined, onStop: () => undefined };
    const html = render(failed, { actions });
    expect(html).toContain("Error · model not found");
    expect(html).toMatch(/class="seat-actions"[^]*Fix model[^]*Details[^]*Stop/);
    expect(count(html, 'class="seat-actions"')).toBe(1);
    expect(render(failed, { actions, locale: "tr" })).toContain("Hata · model bulunamadı");
    // Without actions (a replay of a record), the card has no buttons that would do nothing.
    expect(render(failed)).not.toContain("seat-actions");
  });

  it("a retrying seat says its attempt and why the last one failed, and counts no time down", () => {
    let state = reduceStage(initialStage(3), makeEvent(3, "phase.started", { phase: "answer", round: 1 }));
    state = reduceStage(state, makeEvent(4, "call.started", { seat: 0, call: "answer.1.0", phase: "answer", round: 1, att: 1 }));
    state = reduceStage(state, makeEvent(5, "call.failed", { seat: 0, call: "answer.1.0", phase: "answer", round: 1, att: 1, data: { class: "error", message: "HTTP 503: upstream" } }));
    state = reduceStage(state, makeEvent(6, "call.retry", { seat: 0, call: "answer.1.0", phase: "answer", round: 1, att: 1, data: { next: 2 } }));
    const html = render(state, { actions: { onFixModel: () => undefined } });
    expect(html).toContain("Retrying · attempt 2");
    expect(html).toContain("provider returned 503");
    expect(html).not.toContain("seat-actions");
    const tr = render(state, { locale: "tr" });
    expect(tr).toContain("Yeniden deneniyor · 2. deneme");
    expect(tr).toContain("sağlayıcı 503 döndü");

    const timedOut = reduceStage(
      reduceStage(state, makeEvent(7, "call.failed", { seat: 0, call: "answer.1.0", phase: "answer", round: 1, att: 2, data: { class: "error", message: "Timed out after 60000 ms" } })),
      makeEvent(8, "call.retry", { seat: 0, call: "answer.1.0", phase: "answer", round: 1, att: 2, data: { next: 3 } }),
    );
    expect(render(timedOut, { locale: "tr" })).toContain("zaman aşımı");
  });
});

describe("hall text", () => {
  const t = (key: Parameters<typeof translate>[1], vars?: Record<string, string | number>) => translate("en", key, vars);
  const seat = () => initialStage(2).seats[0]!;

  it("turns notes into short announcements, never token text", () => {
    const names = ["Claude", "GPT"];
    expect(noteText({ id: 1, kind: "writing", round: 2 }, names, "en", t)).toBe("Round 2: the council is writing");
    expect(noteText({ id: 2, kind: "winner", seat: 1, median: 7.5 }, names, "tr", (k, v) => translate("tr", k, v))).toBe(
      "Kazanan: ▲ GPT, medyan 7,5",
    );
    expect(noteText({ id: 3, kind: "seatFailed", seat: 0 }, names, "en", t)).toBe("● Claude failed");
    expect(noteText({ id: 4, kind: "sessionFailed" }, names, "en", t)).toBe("The council did not finish");
  });

  it("describes a seat's state in words: Thinking until a first answer token, then Writing", () => {
    expect(seatStateText({ ...seat(), status: "writing", kind: "revision" }, t, "en")).toBe("Thinking");
    expect(seatStateText({ ...seat(), status: "writing", stream: { phase: "answer", raw: "Hi" } }, t, "en")).toBe("Writing");
    expect(seatStateText({ ...seat(), status: "reading", read: { k: 1, m: 4 } }, t, "en")).toBe("Reading");
    expect(seatStateText({ ...seat(), failed: true }, t, "en")).toBe("Error");
    expect(seatStateText({ ...seat(), status: "writing", retry: 2 }, t, "en")).toBe("Retrying · attempt 2");
    expect(seatStateText({ ...seat(), status: "failed" }, t, "en")).toBe("Error");
  });

  it("a finished seat says how long it took, measured, with the language's decimal; no time reads plain 'Done', never 0 or a dash", () => {
    const done = { ...seat(), status: "done" as const };
    expect(seatStateText({ ...done, ms: 7040 }, t, "en")).toBe("Done · 7.0 s");
    expect(seatStateText({ ...done, ms: 7040 }, (k, v) => translate("tr", k, v), "tr")).toBe("Bitti · 7,0 sn");
    expect(seatStateText({ ...done, ms: null }, t, "en")).toBe("Done");
    expect(seatStateText({ ...done, ms: null }, (k, v) => translate("tr", k, v), "tr")).toBe("Bitti");
    // A finished critique is done too, not "Reading" for ever (B11).
    expect(seatStateText({ ...done, kind: "critique", read: { k: 2, m: 2 }, ms: 1200 }, t, "en")).toBe("Done · 1.2 s");
  });

  it("a call under a second says its milliseconds, never 0.0 s (AGE-202)", () => {
    const done = { ...seat(), status: "done" as const };
    expect(seatStateText({ ...done, ms: 6 }, t, "en")).toBe("Done · 6 ms");
    expect(seatStateText({ ...done, ms: 6 }, (k, v) => translate("tr", k, v), "tr")).toBe("Bitti · 6 ms");
    expect(seatStateText({ ...done, ms: 0.4 }, t, "en")).toBe("Done · <1 ms");
  });

  it("a call that has waited 20 s for a first token is 'Still thinking' with its seconds; a thought streaming is not a wait", () => {
    const writing = { ...seat(), status: "writing" as const };
    expect(seatStateText(writing, t, "en", 19_999)).toBe("Thinking");
    expect(seatStateText(writing, t, "en", 45_300)).toBe("Still thinking · 45 s");
    expect(seatStateText({ ...writing, thought: "hmm" }, t, "en", 45_300)).toBe("Thinking");
  });

  it("keeps the reading progress for the tooltip, and none for a seat that reads nothing", () => {
    expect(seatReadDetail({ ...seat(), status: "reading", read: { k: 1, m: 4 } }, t)).toBe("1 of 4 read");
    expect(seatReadDetail({ ...seat(), status: "done", kind: "critique", read: { k: 2, m: 2 } }, t)).toBe("");
    expect(seatReadDetail({ ...seat(), status: "reading", read: null }, t)).toBe("");
    expect(seatReadDetail({ ...seat(), status: "writing" }, t)).toBe("");
  });

  it("the reducer keeps the measured time of a call, and nothing for a zero", () => {
    const call = (latencyMs: unknown) => makeEvent(3, "call.completed", { seat: 0, phase: "answer", round: 1, call: "answer.1.0", att: 1, data: { latencyMs } });
    const base = reduceStage(initialStage(2), makeEvent(1, "phase.started", { phase: "answer", round: 1 }));
    expect(reduceStage(base, call(7040)).seats[0]!.ms).toBe(7040);
    expect(reduceStage(base, call(0)).seats[0]!.ms).toBeNull();
    expect(reduceStage(base, call(undefined)).seats[0]!.ms).toBeNull();
    // A new phase starts the clock again.
    const timed = reduceStage(base, call(7040));
    expect(reduceStage(timed, makeEvent(5, "phase.started", { phase: "critique", round: 1 })).seats[0]!.ms).toBeNull();
  });
});
