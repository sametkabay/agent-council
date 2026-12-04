// AGE-71: call times and the state of each seat while a session runs. A slow seat must not hold the fast ones in "writing", and the inspector shows how long each call really took.
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { chooseReferee, chooseSeat, form, pressReplay, showInspectorTab, question, startButton } from "./session.ts";

const FAST_MS = 300;
const SLOW_MS = 2500;

/** Fast seats on GPT-5; slow seat on Claude Haiku — delays via `window.__zibbySeatDelays`. */
async function mockUnevenCouncil(page: Page): Promise<void> {
  await page.addInitScript(
    ({ fast, slow }) => {
      (window as unknown as { __zibbySeatDelays?: Record<string, number> }).__zibbySeatDelays = {
        "gpt-5": fast,
        "claude-haiku-4-5-20251001": slow,
      };
    },
    { fast: FAST_MS, slow: SLOW_MS },
  );
}

test.describe("AGE-71 · per-seat timing and status", () => {
  test("a fast seat is done before the slow one, and the inspector times are real", async ({ page }) => {
    test.setTimeout(120_000);
    await mockUnevenCouncil(page);
    await page.goto("/");
    await expect(form(page)).toBeVisible();
    await question(page).fill("Should the main street close at weekends?");
    await chooseSeat(page, 0, /GPT-5/);
    await chooseSeat(page, 1, /GPT-5/);
    await chooseSeat(page, 2, /Claude Haiku/);
    await chooseReferee(page, /No referee/);
    await startButton(page).click();

    const stageSeat = (n: number) => page.locator(`.cs-seat[data-seat="${n}"]`);
    // The slow seat is still writing when the fast ones have handed in their answers.
    await expect(stageSeat(0)).toHaveAttribute("data-status", "done", { timeout: 20_000 });
    await expect(stageSeat(1)).toHaveAttribute("data-status", "done");
    await expect(stageSeat(2)).toHaveAttribute("data-status", "writing");
    await expect(stageSeat(0).locator(".live-text")).toContainText("Mock reply");
    await expect(stageSeat(2).locator(".live-text")).toHaveCount(0);
    // And it gets there too.
    await expect(stageSeat(2)).toHaveAttribute("data-status", "done", { timeout: 20_000 });

    await page.getByRole("button", { name: "Skip animation" }).click({ timeout: 5_000 }).catch(() => undefined);
    await expect(page.locator(".result")).toBeVisible({ timeout: 90_000 });
    await page.getByRole("button", { name: "Inspect the process" }).click();
    await expect(page.getByRole("tab", { name: "Inspector" })).toBeVisible();
    await pressReplay(page, "To end");
    await showInspectorTab(page);

    const calls = page.getByRole("listbox", { name: "Calls" }).getByRole("option");
    await expect(calls.first()).toBeVisible();
    const texts = await calls.allInnerTexts();
    expect(texts.length).toBeGreaterThanOrEqual(12);
    // No call shows 0 ms; the slow seat's calls show seconds, the fast ones hundreds of milliseconds.
    for (const text of texts) expect(text).not.toMatch(/\b0 ms\b/);
    // Four calls of the slow seat (answer, critique, revision, critique) take about 2.5 s each
    // (inspector may show "2.5 s" or "3 s").
    expect(texts.filter((text) => /\b\d+[.,]?\d*\s*s\b/.test(text)).length).toBeGreaterThanOrEqual(4);
    expect(texts.some((text) => /\b\d{3} ms\b/.test(text))).toBe(true);
  });
});
