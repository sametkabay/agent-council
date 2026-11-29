// E1, E2 and the first-model transition: the home screen with no model plays the ambient demo.
// The page clock is faked, so three loops of about 33 s run in seconds.
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { FAKE_KEY, mockProvider, settingsDialog, settingsOpen } from "./helpers.ts";

const START = new Date("2026-03-02T09:00:00");

/** Fakes time, opens the page, and freezes the clock so `runFor` is the only thing that moves it. */
async function openWithClock(page: Page): Promise<void> {
  await page.clock.install({ time: START });
  await page.goto("/");
  await expect(page.getByTestId("home-ambient")).toBeVisible();
  await page.clock.pauseAt(new Date(START.getTime() + 2000));
}

const stage = (page: Page) => page.getByTestId("ambient-stage");
const phase = (page: Page) => stage(page).getAttribute("data-phase");
const question = (page: Page) => page.getByTestId("ambient-question").textContent();

test.describe("E1 · first open, empty store", () => {
  test("the demo plays by itself for three loops, with no score, rank, log or counter", async ({ page }) => {
    await openWithClock(page);

    const phases = new Set<string>();
    const questions: string[] = [];
    // 3 loops of at most 40 s, plus one more second per step of slack.
    for (let elapsed = 0; elapsed < 125_000; elapsed += 500) {
      await page.clock.runFor(500);
      phases.add((await phase(page)) ?? "");
      const now = (await question(page)) ?? "";
      if (now !== "" && now !== questions.at(-1)) questions.push(now);
    }

    // Every phase of the story played, and the scenario changed at the end of each loop.
    for (const name of ["thinking", "writing", "reading", "noting", "revising", "round2", "converging"]) expect(phases.has(name)).toBe(true);
    expect(questions.length).toBeGreaterThanOrEqual(4);
    expect(new Set(questions).size).toBe(4);

    // The screen is the demo and its welcome card: no score, rank, log or counter anywhere in it.
    const home = page.getByTestId("home-ambient");
    await expect(home).toBeVisible();
    await expect(home.locator('[data-testid*="score" i], [data-testid*="rank" i], [data-testid*="log" i], [data-testid*="counter" i]')).toHaveCount(0);
    const text = (await home.innerText()).toLowerCase();
    for (const word of ["score", "rank", "points", "tokens", "puan", "sıralama"]) expect(text).not.toContain(word);
    await expect(page.getByTestId("home-welcome")).toContainText("Ask a question, let the council debate.");
  });

  test("one primary action: New session is secondary until there is a model, and leads to Models", async ({ page }) => {
    await page.goto("/");
    const button = page.getByRole("button", { name: "New session" });
    await expect(button).toHaveClass(/btn--secondary/);
    // The welcome card's "Add a model" is the only primary button on the screen (ui-ux-v3 §4.1, B14).
    const primaries = page.locator(".btn--primary:visible");
    await expect(primaries).toHaveCount(1);
    await expect(primaries).toHaveText("Add a model");
    await button.click();
    const dialog = await settingsOpen(page);
    await expect(page).toHaveURL(/#settings\/models\/new$/);
    await expect(dialog.getByText("At least one model is needed for a session.")).toBeVisible();
  });

  test("nothing on the page shifts while it loads", async ({ page }) => {
    await page.addInitScript(() => {
      (window as unknown as { __cls: number }).__cls = 0;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as unknown as Array<{ hadRecentInput: boolean; value: number }>) {
          if (!entry.hadRecentInput) (window as unknown as { __cls: number }).__cls += entry.value;
        }
      }).observe({ type: "layout-shift", buffered: true });
    });
    await page.goto("/");
    await expect(page.getByTestId("home-ambient")).toBeVisible();
    await page.waitForTimeout(4000);
    expect(await page.evaluate(() => (window as unknown as { __cls: number }).__cls)).toBeLessThan(0.1);
  });
});

test.describe("E1b · the phone's first screen (ui-ux-v3 §4.1, B15)", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("Add a model, How does it work? and Pause are on the first screen, and a card is always with its owner", async ({ page }) => {
    await openWithClock(page);
    for (const control of [page.getByRole("button", { name: "Add a model" }), page.getByRole("button", { name: "How does it work?" }), page.getByTestId("ambient-pause")]) {
      await expect(control).toBeInViewport({ ratio: 1 });
    }
    await expect(stage(page)).toHaveAttribute("data-layout", "stack");
    // Through a whole pass, the page never grows: every card body has a fixed height.
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    for (let elapsed = 0; elapsed < 40_000; elapsed += 1000) {
      await page.clock.runFor(1000);
      expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(height);
      for (const seat of [0, 1, 2]) await expect(page.getByTestId(`ambient-seat-${seat}`).getByTestId(`ambient-card-${seat}`)).toHaveCount(1);
      // The phone shows no struck words, ever.
      await expect(page.locator(".ambient__seg--del")).toHaveCount(0);
    }
  });
});

test.describe("E2 · pause and reduced motion", () => {
  test("Pause freezes the scene, Play resumes it, and the choice stays for the tab", async ({ page }) => {
    await openWithClock(page);
    await page.clock.runFor(8000);
    const pause = page.getByTestId("ambient-pause");
    await expect(pause).toHaveAttribute("aria-pressed", "false");
    await pause.click();
    await expect(pause).toHaveAttribute("aria-pressed", "true");
    await expect(stage(page)).toHaveAttribute("data-paused", "true");

    const card = page.getByTestId("ambient-card-0");
    const frozen = { text: await card.innerText(), phase: await phase(page) };
    await page.clock.runFor(10_000);
    expect(await card.innerText()).toBe(frozen.text);
    expect(await phase(page)).toBe(frozen.phase);

    // A reload keeps the pause.
    await page.reload();
    await expect(page.getByTestId("ambient-pause")).toHaveAttribute("aria-pressed", "true");

    await page.getByTestId("ambient-pause").click();
    await expect(page.getByTestId("ambient-pause")).toHaveAttribute("aria-pressed", "false");
    await expect(stage(page)).not.toHaveAttribute("data-paused", "true");
  });

  test("with reduced motion nothing flies and a slide show rotates", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openWithClock(page);

    await expect(stage(page)).toHaveAttribute("data-slide", "true");
    await expect(page.getByTestId("home-ambient")).toHaveAttribute("data-reduced", "true");
    // No ring turns around a seat, and no typing cursor blinks.
    await expect(page.locator('.seat-unit__avatar[data-ring="true"]')).toHaveCount(0);
    await expect(page.locator(".ambient__cursor")).toHaveCount(0);

    const seen = new Set<string>();
    for (let elapsed = 0; elapsed < 30_000; elapsed += 500) {
      await page.clock.runFor(500);
      seen.add(`${await phase(page)}|${await page.getByTestId("ambient-caption").textContent()}`);
      // No paper flies; the reader's chip says whose card it reads.
      await expect(page.locator(".paper-token")).toHaveCount(0);
    }
    expect(seen.size).toBeGreaterThanOrEqual(4);
    // Every card stays fully drawn between slides (B30): only the words fade, for 140 ms at most.
    for (const card of await page.locator(".idea-card").all()) expect(await card.evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
  });
});

test.describe("the first model", () => {
  test("saving it fades the demo within a second and opens the composer; deleting the last model brings the demo back", async ({ page }) => {
    await mockProvider(page, "https://api.openai.com/**", () => ({ json: { data: [{ id: "gpt-x" }] } }));
    await page.goto("/#settings/models");
    const dialog = await settingsOpen(page);
    await expect(page.getByTestId("home-ambient")).toBeAttached();

    await dialog.getByRole("button", { name: "Add your first model" }).click();
    await dialog.getByRole("button", { name: /^OpenAI/ }).click();
    await dialog.getByLabel("API key", { exact: true }).fill(FAKE_KEY);
    await dialog.getByLabel("Model", { exact: true }).fill("gpt-x");
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(dialog.getByText(/^Model added: gpt-x/)).toBeVisible();

    // The demo is gone within its 900 ms fade; the composer is there, and New session is live.
    await expect(page.getByTestId("home-ambient")).toHaveCount(0, { timeout: 1500 });
    await page.keyboard.press("Escape");
    await expect(settingsDialog(page)).not.toHaveAttribute("open", "");
    await expect(page.locator("#setup-question")).toBeVisible();
    await expect(page.getByRole("button", { name: "New session" })).not.toHaveAttribute("aria-disabled", "true");
    // The empty form is not an error yet.
    await expect(page.locator(".issues")).toHaveCount(0);

    await page.goto("/#settings/models");
    const again = await settingsOpen(page);
    await again.locator("li.model-row").first().getByRole("button", { name: "More actions for gpt-x" }).click();
    await page.getByRole("button", { name: "Delete gpt-x" }).click();
    await expect(again.locator("li.model-row")).toHaveCount(0);
    await expect(page.getByTestId("home-ambient")).toBeAttached();
  });
});
