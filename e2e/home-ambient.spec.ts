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

  test("the New session button waits for a model, and says so", async ({ page }) => {
    await page.goto("/");
    const button = page.getByRole("button", { name: "New session" });
    await expect(button).toHaveAttribute("aria-disabled", "true");
    // Playwright counts aria-disabled as disabled; a person can still click it, and it explains itself.
    await button.click({ force: true });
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
    await expect(page.locator('.ambient__avatar[data-ring="true"]')).toHaveCount(0);
    await expect(page.locator(".ambient__cursor")).toHaveCount(0);

    const seen = new Set<string>();
    const positions = new Set<string>();
    for (let elapsed = 0; elapsed < 30_000; elapsed += 500) {
      await page.clock.runFor(500);
      seen.add(`${await phase(page)}|${await page.getByTestId("ambient-caption").textContent()}`);
      positions.add(await page.locator(".ambient__pos").first().evaluate((el) => (el as HTMLElement).style.transform));
    }
    // The slides change; a card only ever sits at one of the four seats (a flight would pass through many positions).
    expect(seen.size).toBeGreaterThanOrEqual(4);
    expect(positions.size).toBeLessThanOrEqual(4);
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
    await again.locator("li.model-row").first().getByRole("button", { name: "Delete gpt-x" }).click();
    await expect(again.locator("li.model-row")).toHaveCount(0);
    await expect(page.getByTestId("home-ambient")).toBeAttached();
  });
});
