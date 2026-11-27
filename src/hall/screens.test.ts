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
import { buildResultView } from "./resultView.ts";
import { runSession } from "./runSession.ts";
import { testConfig, type ModelSpec } from "@/testing/testConfig";

const LONG = "The report lists 42 findings across 7 sections. ".repeat(60);
const SHORT = "The report lists 42 findings.";
const noop = () => undefined;

async function record(
  referee: "none" | ModelSpec,
  options: Partial<CouncilServerOptions> = {},
): Promise<SessionRecord> {
  const vault = new KeyVault(memoryStorage(), memoryStorage());
  vault.set("openai", "test-key-1234567890", false);
  const server = createCouncilServer({ answer: () => LONG, referee: () => SHORT, ...options });
  return runSession({
    config: testConfig({ seats: { provider: "openai", model: "typed" }, referee }),
    question: "What did the report find?",
    vault,
    fetch: server.fetch,
    seed: 2,
  });
}

const REF: ModelSpec = { provider: "openai", model: "ref" };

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
    const html = screen("en", await record(REF));
    expect(html).toContain("AI summary");
    expect(html).toContain(SHORT);
    expect(html).toContain("Full text, not shortened");
    expect(html.indexOf(SHORT)).toBeLessThan(html.indexOf("Full text"));
    expect(html).toContain("Other answers");
    expect(html).toContain("Summarize with the referee");
  });

  it("when the summary was rejected: says so and shows the full text", async () => {
    const html = screen("en", await record(REF, { referee: () => "bad 31337" }));
    expect(html).toContain("Summary not used");
    expect(html).not.toContain("AI summary");
    expect(html).toContain("The report lists 42 findings across 7 sections.");
  });

  it("with 'no referee' and a long winner: the full text is a foldable block, open", async () => {
    const html = screen("tr", await record("none"));
    expect(html).toContain("Hakem yok");
    expect(html).toMatch(/<details open="" class="full-text">/);
    expect(html).not.toContain("AI özet");
    expect(html).not.toContain("Hakemle özetle");
  });

  it("a short winner is shown plainly, with no badge and no fold", async () => {
    const html = screen("en", await record("none", { answer: () => "Short answer." }));
    expect(html).toContain("Short answer.");
    expect(html).not.toContain("AI summary");
    expect(html).not.toContain("Full text");
  });

  it("an opened answer shows its own AI badge, or the failure notice", async () => {
    const rec = await record(REF);
    const ok = screen("en", rec, { "1": { ok: true, text: "Gist of two.", profileId: "referee" }, "2": { ok: false, reason: "too_long" } });
    expect(ok).toContain("Gist of two.");
    expect(ok.match(/AI summary/g)?.length).toBeGreaterThanOrEqual(2);
    expect(ok).toContain("Summary not used");
  });

  it("a failed session shows the failure and no winner", async () => {
    const html = screen("en", await record("none", { override: () => ({ status: 500, text: "down" }) }));
    expect(html).toContain("The session did not finish");
    expect(html).not.toContain("Winning answer");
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
