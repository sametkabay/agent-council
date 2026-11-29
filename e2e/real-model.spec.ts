// AGE-71/72/73, optional: one real session against a local OpenAI-compatible gateway (LiteLLM).
// It walks the "Real-model pass" of AGENTS.md: call and seat times above zero, each seat going
// waiting → thinking → done on its own, replies and thoughts growing live in the cards and the
// inspector, a flush header, a fixed page with a scrolling log, and desktop/mobile in both themes.
//
//   LITELLM_KEY=... npm run e2e -- e2e/real-model.spec.ts --project=chromium
//
// Without LITELLM_KEY the spec is skipped. The key is only ever typed into the key field of the
// model form: it is set from the page (so no action log carries it), traces and videos are off, and
// every message that leaves the test is scrubbed. Screenshots show the hall and the inspector, never
// the settings form.
import { test as base, expect, type Page } from "@playwright/test";
import { chooseReferee, open, pressReplay, showInspectorTab } from "./session.ts";

const KEY = process.env.LITELLM_KEY?.trim() ?? "";
const BASE_URL = process.env.LITELLM_URL ?? "http://localhost:4000/v1";
const MODELS = (
  process.env.LITELLM_MODELS ??
  "evren/gemma-4-31b,evren/qwen3.8-flash-next,evren/deepseek-v4.1-flash"
).split(",");

const test = base;
// A step that cannot act fails in 15 s with its locator, instead of waiting out the whole session.
test.use({
  trace: "off",
  video: "off",
  screenshot: "off",
  viewport: { width: 1440, height: 900 },
  locale: "en-US",
  actionTimeout: 15_000,
});
test.skip(KEY === "", "set LITELLM_KEY to run the real-model session");

const scrub = (text: string) =>
  KEY === "" ? text : text.split(KEY).join("<key>");

/** Page size against the window: on a desktop screen the page itself must not scroll. */
const pageFits = (page: Page) =>
  page.evaluate(() => ({
    scrollY: window.scrollY,
    fitsHeight: document.documentElement.scrollHeight <= window.innerHeight,
    fitsWidth: document.documentElement.scrollWidth <= window.innerWidth,
  }));

/** The top bar spans the window: no gap on the right, and the last control sits near the edge. */
async function expectHeaderFlush(page: Page, where: string) {
  const bar = await page.locator("header.topbar").boundingBox();
  const width = await page.evaluate(() => document.documentElement.clientWidth);
  expect(bar, `${where}: the top bar is there`).not.toBeNull();
  if (!bar) return;
  expect(Math.abs(bar.x), `${where}: no gap on the left`).toBeLessThanOrEqual(
    1,
  );
  expect(
    Math.abs(bar.x + bar.width - width),
    `${where}: no gap on the right`,
  ).toBeLessThanOrEqual(1);
  const last = await page.locator("header.topbar button").last().boundingBox();
  if (last)
    expect(
      width - (last.x + last.width),
      `${where}: the last control sits at the right edge`,
    ).toBeLessThanOrEqual(80);
}

/** Desktop: the page and the table stay put while the log panel scrolls on its own. */
async function expectLogScrollsAlone(page: Page) {
  await page.getByRole("tab", { name: "Log" }).click();
  const panel = page.locator("#rv-shell-panel-log");
  await expect(panel).toBeVisible();
  await expect(panel.locator(".ins-row").first()).toBeVisible();
  const before = {
    page: await pageFits(page),
    stage: await page.locator(".rv-main").boundingBox(),
  };
  expect(
    before.page.fitsHeight && before.page.fitsWidth,
    "the page itself does not scroll",
  ).toBe(true);
  const scrolled = await panel.evaluate((el) => {
    const box = [el, ...Array.from(el.querySelectorAll<HTMLElement>("*"))].find(
      (node) => {
        const overflowY = getComputedStyle(node).overflowY;
        return (
          (overflowY === "auto" || overflowY === "scroll") &&
          node.scrollHeight > node.clientHeight
        );
      },
    );
    if (!box) return null;
    box.scrollTo(0, 99_999);
    return box.scrollTop;
  });
  expect(
    scrolled,
    "the log panel has its own scroll and it moved",
  ).toBeGreaterThan(0);
  const after = {
    page: await pageFits(page),
    stage: await page.locator(".rv-main").boundingBox(),
  };
  expect(after.page.scrollY, "the page did not move").toBe(0);
  expect(
    after.page.fitsHeight && after.page.fitsWidth,
    "the page still does not scroll",
  ).toBe(true);
  expect(after.stage, "the table did not move").toEqual(before.stage);
}

/** Calls the inspector lists carry a time: one number each, above zero. */
function expectRealTimes(rows: string[], where: string) {
  expect(rows.length, `${where}: calls are listed`).toBeGreaterThan(0);
  for (const row of rows) {
    expect(row, `${where}: no call shows 0 ms`).not.toMatch(/\b0 ms\b/);
    const time = row.match(/(\d+(?:[.,]\d+)?) (ms|s)\b/);
    expect(time, `${where}: a call shows its time`).not.toBeNull();
    if (time)
      expect(
        Number.parseFloat((time[1] ?? "0").replace(",", ".")),
        `${where}: a call time is above zero`,
      ).toBeGreaterThan(0);
  }
}

test("a real session: times, per-seat transitions, live text, layout and themes", async ({
  page,
  isMobile,
}, info) => {
  test.skip(isMobile, "the real-model pass drives its own viewports");
  test.setTimeout(20 * 60_000);
  try {
    await page.goto("/#settings/models");
    const settings = page.locator("dialog.settings");
    await expect(settings).toBeVisible();
    for (const model of [...new Set(MODELS)]) {
      await settings
        .getByRole("button", { name: /Add your first model|Add model/ })
        .first()
        .click();
      await settings.getByRole("button", { name: /^Custom endpoint/ }).click();
      await settings.getByLabel("Base URL", { exact: true }).fill(BASE_URL);
      await settings
        .getByRole("radio", { name: "Bearer", exact: true })
        .click();
      const field = settings.getByLabel("API key", { exact: true });
      if ((await field.count()) > 0) {
        await field.evaluate((input, value) => {
          const set = Object.getOwnPropertyDescriptor(
            HTMLInputElement.prototype,
            "value",
          )?.set;
          set?.call(input, value);
          input.dispatchEvent(new Event("input", { bubbles: true }));
        }, KEY);
      }
      await settings.getByLabel("Model", { exact: true }).fill(model);
      await settings.getByRole("button", { name: "Save", exact: true }).click();
      await expect(
        settings.locator("li.model-row").filter({ hasText: model }),
      ).toHaveCount(1);
    }
    await page.keyboard.press("Escape");
    await expect(settings).toBeHidden();
    await expectHeaderFlush(page, "composer");

    // The composer opens with three seats; the six-seat pass raises the count first.
    const more = page.getByRole("button", { name: "More agents", exact: true });
    while (
      (await page.locator("#seat-chip-0").count()) > 0 &&
      (await page.locator(`#seat-chip-${MODELS.length - 1}`).count()) === 0
    ) {
      await more.click();
    }
    await page
      .locator("#setup-question")
      .fill(
        "Should a city close its main street to cars on weekends? Answer in about 60 words.",
      );
    // The shared steps wait for each list to be open before they pick from it (AGE-94).
    for (const [n, model] of MODELS.entries()) {
      await open(page.locator(`#seat-chip-${n}`));
      await page
        .getByRole("option", { name: model })
        .first()
        .dispatchEvent("click");
    }
    await chooseReferee(page, /No referee/);
    await page.getByRole("button", { name: /Start the council/ }).click();

    // First answer round: when does each seat turn to "done"?
    const stage = (n: number) => page.locator(`.cs-seat[data-seat="${n}"]`);
    const doneAt = new Map<number, number>();
    // AGE-72: what each card showed while its call ran: the lengths of the streamed reply, and whether a thought was offered.
    const lengths = new Map<number, Set<number>>();
    const thoughts = new Set<number>();
    // Per seat: the statuses it went through, in order (idle → writing → done), and the states its card showed.
    const statuses = new Map<number, string[]>();
    const cardStates = new Map<number, Set<string>>();
    // The inspector follows the running call (desktop): lengths of its reply, and whether its thought showed.
    const liveReply = new Set<number>();
    let liveThought = false;
    // The page stays put while the session runs.
    const scrollYs = new Set<number>();
    let pageScrolled = false;
    let header = false;
    let proved = false;
    // AGE-157: the reader opened on a seat that is still writing: the lengths its answer showed, and the seat it was on.
    let readerTried = false;
    const readerLengths = new Set<number>();
    // The frames of ui-ux-v3 §9 WP3: about 1 s, 12 s and 50 s into the run, and one while the scores are drawn.
    // The inspector is closed (the default) until the 13 s frame opens it.
    const frames = [
      { at: 1_000, name: "frame-01s", open: false },
      { at: 12_000, name: "frame-12s", open: false },
      { at: 13_000, name: "frame-13s-inspector-open", open: true },
      { at: 50_000, name: "frame-50s-inspector-open", open: false },
      // B21: the inspector at 95 s of a running council (the baseline is age149-once-calisan, desktop-light-en-110).
      { at: 95_000, name: "frame-95s-inspector", open: false },
    ];
    let scoringShot = false;
    const started = Date.now();
    const takeFrames = async () => {
      const frame = frames[0];
      if (frame && Date.now() - started >= frame.at) {
        frames.shift();
        if (frame.open)
          await page
            .getByRole("button", { name: "Inspector", exact: true })
            .click();
        await page.screenshot({ path: info.outputPath(`${frame.name}.png`) });
      }
      const phase =
        (await page
          .locator(".table-center__phase")
          .first()
          .textContent({ timeout: 300 })
          .catch(() => "")) ?? "";
      if (!scoringShot && phase.includes("Scoring")) {
        scoringShot = true;
        await page.screenshot({ path: info.outputPath("frame-scoring.png") });
      }
    };
    const liveCall = page.getByRole("region", { name: "Live call" }).first();
    while (doneAt.size < MODELS.length && Date.now() - started < 5 * 60_000) {
      // A session that ended before every seat answered is a failure, not a wait.
      if (
        await page
          .locator(".error-summary, .result [role=alert]")
          .first()
          .isVisible()
          .catch(() => false)
      ) {
        const why =
          (await page
            .locator(".error-summary, .result [role=alert]")
            .first()
            .innerText()
            .catch(() => "")) ?? "";
        throw new Error(
          `the session ended before every seat answered: ${why.replace(/\s+/g, " ")}`,
        );
      }
      const fit = await pageFits(page);
      scrollYs.add(fit.scrollY);
      if (!fit.fitsHeight || !fit.fitsWidth) pageScrolled = true;
      if (
        !header &&
        (await page.locator(".app").getAttribute("data-screen")) === "running"
      ) {
        header = true;
        await expectHeaderFlush(page, "running");
      }
      await takeFrames();
      if (await liveCall.isVisible().catch(() => false)) {
        const reply =
          (await liveCall
            .getByRole("region", { name: "Reply so far" })
            .textContent({ timeout: 500 })
            .catch(() => "")) ?? "";
        if (reply !== "") liveReply.add(reply.length);
        if (
          (await liveCall
            .getByRole("region", { name: "Thinking" })
            .count()
            .catch(() => 0)) > 0
        )
          liveThought = true;
      }
      for (let n = 0; n < MODELS.length; n += 1) {
        if (doneAt.has(n)) continue;
        const status = (await stage(n).getAttribute("data-status")) ?? "";
        const seen = statuses.get(n) ?? [];
        if (seen[seen.length - 1] !== status && status !== "")
          statuses.set(n, [...seen, status]);
        if (status === "done") {
          doneAt.set(n, Date.now() - started);
          continue;
        }
        const card = stage(n).locator(".idea-card");
        const chipState = await stage(n)
          .locator(".status-chip")
          .getAttribute("data-status", { timeout: 500 })
          .catch(() => null);
        if (chipState)
          cardStates.set(
            n,
            (cardStates.get(n) ?? new Set<string>()).add(chipState),
          );
        const toggle = card.locator(".live-think");
        if ((await toggle.count()) > 0) thoughts.add(n);
        const live = card.locator('.live-text[data-live="true"]');
        if ((await live.count()) > 0) {
          const text =
            (await live
              .first()
              .textContent({ timeout: 1000 })
              .catch(() => "")) ?? "";
          if (text !== "")
            lengths.set(
              n,
              (lengths.get(n) ?? new Set<number>()).add(text.length),
            );
          if (!proved && text.length > 20 && (await toggle.count()) > 0) {
            // The thought streams apart from the reply: open it and keep the picture.
            proved = true;
            await toggle.click();
            await page.waitForTimeout(150);
            await page.screenshot({
              path: info.outputPath("hall-streaming-thought.png"),
            });
            await toggle.click();
            await page.screenshot({
              path: info.outputPath("hall-streaming-reply.png"),
            });
          }
        }
      }
      if (!readerTried) {
        // Open the reader on a seat that is writing now, watch its answer grow, then close it with Esc.
        for (let n = 0; n < MODELS.length && !readerTried; n += 1) {
          if (doneAt.has(n)) continue;
          const read = stage(n).locator(".idea-card__read");
          if (
            (await read.count()) === 0 ||
            !(await read.isVisible().catch(() => false))
          )
            continue;
          readerTried = true;
          await read.click();
          const reader = page.getByTestId("seat-reader");
          await expect(reader).toBeVisible();
          const answer = reader.getByRole("region", { name: "Answer" });
          for (let look = 0; look < 40; look += 1) {
            const text =
              (await answer.textContent({ timeout: 1000 }).catch(() => "")) ??
              "";
            if (text !== "") readerLengths.add(text.length);
            if (look === 3)
              await page.screenshot({
                path: info.outputPath("reader-live.png"),
              });
            if (readerLengths.size >= 3) break;
            await page.waitForTimeout(250);
          }
          await page.keyboard.press("Escape");
          await expect(reader).toHaveCount(0);
          await expect(read).toBeFocused();
        }
      }
      await page.waitForTimeout(100);
    }
    info.annotations.push({
      type: "reader-lengths",
      description: JSON.stringify([...readerLengths]),
    });
    expect(readerTried, "the reader was opened on a seat while it wrote").toBe(
      true,
    );
    expect(
      readerLengths.size,
      "the reader showed the seat's text",
    ).toBeGreaterThanOrEqual(1);
    info.annotations.push({
      type: "streamed-lengths",
      description: JSON.stringify(
        [...lengths.entries()].map(([n, set]) => [n, set.size]),
      ),
    });
    info.annotations.push({
      type: "seat-statuses",
      description: JSON.stringify([...statuses.entries()]),
    });
    info.annotations.push({
      type: "inspector-live-steps",
      description: JSON.stringify([liveReply.size, liveThought]),
    });
    // Streaming: a card's reply grows in several steps, and so does the inspector's live reply (desktop).
    expect(
      Math.max(...[...lengths.values()].map((set) => set.size)),
      "a card's text grows in several steps",
    ).toBeGreaterThanOrEqual(3);
    expect(
      liveReply.size,
      "the inspector's live reply grows in several steps",
    ).toBeGreaterThanOrEqual(2);
    // Reasoning: shown live wherever a model emits it. Not every model does, so this only checks what was offered.
    if (thoughts.size > 0)
      expect(
        liveThought,
        "a thought a card offers is also live in the inspector",
      ).toBe(true);
    info.annotations.push({
      type: "thinking-seats",
      description: JSON.stringify([...thoughts]),
    });
    // Each seat moves on its own: waiting (idle) → writing → done, and its card is "thinking" on the way.
    for (let n = 0; n < MODELS.length; n += 1) {
      const path = statuses.get(n) ?? [];
      expect(path[path.length - 1], `seat ${n} ends done`).toBe("done");
      if (path.includes("writing"))
        expect(
          path.indexOf("writing"),
          `seat ${n} writes before it is done`,
        ).toBeLessThan(path.indexOf("done"));
      // A fast model may go from "thinking" to "writing" between two looks; either shows the seat working on its own.
      expect(
        [...(cardStates.get(n) ?? [])].some((state) =>
          ["thinking", "thinkingLong", "writing"].includes(state),
        ),
        `seat ${n}'s chip showed it working while its call ran`,
      ).toBe(true);
    }
    // The page did not move or scroll while the session ran.
    expect(
      [...scrollYs],
      "the page never scrolled while the session ran",
    ).toEqual([0]);
    expect(pageScrolled, "the page fits the window while the session ran").toBe(
      false,
    );
    const times = [...doneAt.values()];
    info.annotations.push({
      type: "answer-done-ms",
      description: JSON.stringify([...doneAt.entries()]),
    });
    expect(times).toHaveLength(MODELS.length);
    expect(
      Math.min(...times),
      "a seat's first answer takes real time",
    ).toBeGreaterThan(0);
    expect(
      Math.max(...times) - Math.min(...times),
      "the seats finish at different times",
    ).toBeGreaterThan(300);
    await page.screenshot({ path: info.outputPath("hall-after-answers.png") });
    // Keep taking the frames on the running session until it ends: the 50 s one and the one while the scores are drawn.
    const finishBy = Date.now() + 12 * 60_000;
    while (
      Date.now() < finishBy &&
      !(await page
        .locator(".result")
        .isVisible()
        .catch(() => false))
    ) {
      await takeFrames();
      await page.waitForTimeout(250);
    }

    await expect(page.locator(".result")).toBeVisible({ timeout: 12 * 60_000 });
    await page.screenshot({ path: info.outputPath("result.png") });
    await page.getByRole("button", { name: "Inspect the process" }).click();
    await expect(page.getByRole("tab", { name: "Inspector" })).toBeVisible();
    await pressReplay(page, "To end");
    await showInspectorTab(page);
    const calls = page
      .getByRole("listbox", { name: "Calls" })
      .getByRole("option");
    await expect(calls.first()).toBeVisible();
    const texts = await calls.allInnerTexts();
    expect(texts.length).toBeGreaterThanOrEqual(MODELS.length * 4);
    expectRealTimes(texts, "inspector");
    // The first call's metrics carry a latency above zero.
    await calls.first().click();
    await page.getByRole("tab", { name: "Metrics" }).click();
    const latency = await page
      .locator(".ins-card")
      .filter({ hasText: /Latency/ })
      .first()
      .innerText();
    expectRealTimes([latency], "metrics");
    await page.getByRole("tab", { name: "Stream" }).click();
    // A model that emits reasoning puts a folded Thinking <pre> first; the reply is the first visible one.
    await expect(page.locator(".ins-pre:visible").first()).toBeVisible();
    const thought = page.locator("details.ins-thought").first();
    if ((await thought.count()) > 0) {
      if (!(await thought.evaluate((el) => (el as HTMLDetailsElement).open)))
        await thought.locator("summary").click();
      await expect(
        thought.getByRole("region", { name: "Thinking" }),
      ).toBeVisible();
    }
    await page.screenshot({ path: info.outputPath("inspector.png") });

    // Desktop: flush header, fixed page, and a log that scrolls alone.
    await expectHeaderFlush(page, "inspector");
    await expectLogScrollsAlone(page);

    // Desktop and mobile, light and dark: no sideways overflow, a flush bar, a readable picture.
    const views = [
      { name: "desktop", width: 1440, height: 900 },
      { name: "mobile", width: 390, height: 844 },
    ];
    for (const view of views) {
      for (const scheme of ["light", "dark"] as const) {
        const where = `${view.name} ${scheme}`;
        await page.setViewportSize({ width: view.width, height: view.height });
        await page.emulateMedia({ colorScheme: scheme });
        await expect
          .poll(
            () =>
              page.evaluate(() =>
                document.documentElement.getAttribute("data-theme"),
              ),
            { message: where },
          )
          .toBe(scheme);
        const fit = await pageFits(page);
        expect(fit.fitsWidth, `${where}: no sideways overflow`).toBe(true);
        if (view.name === "desktop") {
          expect(fit.fitsHeight, `${where}: the page does not scroll`).toBe(
            true,
          );
          await expectHeaderFlush(page, where);
        }
        await page.screenshot({
          path: info.outputPath(`inspector-${view.name}-${scheme}.png`),
        });
      }
    }
  } catch (error) {
    const failure = error instanceof Error ? error : new Error(String(error));
    throw new Error(scrub(failure.message));
  }
});
