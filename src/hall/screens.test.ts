import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "@/App.tsx";
import type { LazySummary, SessionRecord } from "@/storage/db";
import { createCouncilServer, type CouncilServerOptions } from "@/testing/fakeFetch";
import { memoryStorage } from "@/testing/memoryStorage";
import { KeyVault } from "@/vault/keyVault";
import { HistoryList } from "./HistoryList.tsx";
import { ResultScreen } from "./ResultScreen.tsx";
import { SetupForm } from "./SetupForm.tsx";
import { buildResultView } from "./resultView.ts";
import { runSession } from "./runSession.ts";
import { createInitialSetup, draftToConfig, validateSetup, type SetupDraft } from "./setup.ts";

const LONG = "The report lists 42 findings across 7 sections. ".repeat(60);
const SHORT = "The report lists 42 findings.";
const noop = () => undefined;

async function record(
  referee: SetupDraft["referee"],
  options: Partial<CouncilServerOptions> = {},
): Promise<SessionRecord> {
  const draft = createInitialSetup();
  draft.seats = draft.seats.map(() => ({ provider: "openai", model: "typed" }));
  draft.referee = referee;
  const vault = new KeyVault(memoryStorage(), memoryStorage());
  vault.set("openai", "test-key-1234567890", false);
  const server = createCouncilServer({ answer: () => LONG, referee: () => SHORT, ...options });
  return runSession({
    config: draftToConfig(draft, { lang: "en", theme: "dark" }),
    question: "What did the report find?",
    vault,
    fetch: server.fetch,
    seed: 2,
  });
}

function screen(locale: "en" | "tr", rec: SessionRecord, lazy: Record<string, LazySummary> = {}) {
  const withLazy = { ...rec, lazy };
  return renderToStaticMarkup(
    createElement(ResultScreen, {
      locale,
      view: buildResultView(rec.events),
      record: withLazy,
      onSummarize: async (): Promise<LazySummary> => ({ ok: false, reason: "x" }),
      onNew: noop,
    }),
  );
}

describe("result screen", () => {
  it("shows the AI summary with its badge first, and the full text one click away", async () => {
    const html = screen("en", await record({ mode: "model", provider: "openai", model: "ref" }));
    expect(html).toContain("AI summary");
    expect(html).toContain(SHORT);
    expect(html).toContain("Full text, not shortened");
    expect(html.indexOf(SHORT)).toBeLessThan(html.indexOf("Full text"));
    expect(html).toContain("Other answers");
    expect(html).toContain("Summarize with the referee");
  });

  it("when the summary was rejected: says so and shows the full text", async () => {
    const html = screen("en", await record({ mode: "model", provider: "openai", model: "ref" }, { referee: () => "bad 31337" }));
    expect(html).toContain("Summary not used");
    expect(html).not.toContain("AI summary");
    expect(html).toContain("The report lists 42 findings across 7 sections.");
  });

  it("with 'no referee' and a long winner: the full text is a foldable block, open", async () => {
    const html = screen("tr", await record({ mode: "none" }));
    expect(html).toContain("Hakem yok");
    expect(html).toMatch(/<details open="" class="full-text">/);
    expect(html).not.toContain("AI özet");
    expect(html).not.toContain("Hakemle özetle");
  });

  it("a short winner is shown plainly, with no badge and no fold", async () => {
    const html = screen("en", await record({ mode: "none" }, { answer: () => "Short answer." }));
    expect(html).toContain("Short answer.");
    expect(html).not.toContain("AI summary");
    expect(html).not.toContain("Full text");
  });

  it("an opened answer shows its own AI badge, or the failure notice", async () => {
    const rec = await record({ mode: "model", provider: "openai", model: "ref" });
    const ok = screen("en", rec, { "1": { ok: true, text: "Gist of two.", profileId: "referee" }, "2": { ok: false, reason: "too_long" } });
    expect(ok).toContain("Gist of two.");
    expect(ok.match(/AI summary/g)?.length).toBeGreaterThanOrEqual(2);
    expect(ok).toContain("Summary not used");
  });

  it("a failed session shows the failure and no winner", async () => {
    const html = screen("en", await record({ mode: "none" }, { override: () => ({ status: 500, text: "down" }) }));
    expect(html).toContain("The session did not finish");
    expect(html).not.toContain("Winning answer");
  });
});

describe("setup form", () => {
  const vault = new KeyVault(memoryStorage(), memoryStorage());

  function form(draft: SetupDraft, question = "") {
    return renderToStaticMarkup(
      createElement(SetupForm, {
        locale: "en",
        draft,
        onDraft: noop,
        question,
        onQuestion: noop,
        vault,
        issues: validateSetup(draft, () => false),
        onKeysChanged: noop,
        onStart: noop,
      }),
    );
  }

  it("starts blocked, with no provider, model or referee chosen and no key fields", () => {
    const html = form(createInitialSetup());
    // A blank form is not an error yet: the list of what is missing waits for the first touch.
    expect(html).not.toContain("Choose a referee model, or choose");
    expect(html).not.toContain('class="issues"');
    expect(html).toMatch(/<button type="submit" class="primary" disabled="">/);
    expect(html).not.toContain('type="password"');
    const selected = [...html.matchAll(/<option value="([^"]*)" selected/g)].map((match) => match[1]);
    expect(selected).toEqual(["", "", "", "unset"]);
    expect(html).toContain("No model is preselected or suggested");
    expect(html.match(/<legend>Seat \d<\/legend>/g)).toHaveLength(3);
  });

  it("shows key fields for providers in use, and a model picker for the referee", () => {
    const draft = createInitialSetup();
    draft.seats = draft.seats.map(() => ({ provider: "anthropic", model: "m" }));
    draft.referee = { mode: "model", provider: "gemini", model: "r" };
    const html = form(draft, "A question");
    expect(html).toContain("Anthropic key");
    expect(html).toContain("Gemini key");
    expect(html).not.toContain("OpenAI key");
    expect(html).toContain('type="password"');
    expect(html).toContain("about 12 model calls");
  });
});

describe("history list and app shell", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("lists sessions, or says there are none", () => {
    const empty = renderToStaticMarkup(createElement(HistoryList, { locale: "en", items: [], onOpen: noop, onDelete: noop }));
    expect(empty).toContain("No saved sessions yet.");
    const html = renderToStaticMarkup(
      createElement(HistoryList, {
        locale: "tr",
        items: [
          { sid: "a", createdAt: 1, question: "Bir soru", status: "completed", winnerSeat: 1 },
          { sid: "b", createdAt: 2, question: "Bozuk", status: "failed", winnerSeat: null },
          { sid: "c", createdAt: 3, question: "Yarım", status: "completed", winnerSeat: null },
        ],
        onOpen: noop,
        onDelete: noop,
      }),
    );
    expect(html).toContain("kazanan: koltuk 2");
    expect(html).toContain("başarısız");
  });

  it("the app opens on the setup screen; language and theme live in Settings, not in the top bar", () => {
    vi.stubGlobal("localStorage", memoryStorage());
    vi.stubGlobal("sessionStorage", memoryStorage());
    const html = renderToStaticMarkup(createElement(App));
    // The library is still being read, so the home screen draws neither the demo nor the form.
    expect(html).toContain('data-screen="setup"');
    expect(html).toContain('class="home-loading"');
    const bar = html.slice(html.indexOf("<header"), html.indexOf("</header>"));
    expect(bar).toContain('aria-label="History"');
    expect(bar).toContain('aria-label="Settings"');
    expect(bar).toContain("New session");
    expect(bar).not.toContain(">TR<");
    expect(bar).not.toContain(">EN<");
    expect(bar).not.toContain(">Light<");
    expect(bar).not.toContain(">Dark<");
    // Both now sit in the Settings dialog, in General.
    expect(html).toContain('aria-label="Language"');
    expect(html).toContain('aria-label="Theme"');
  });
});
