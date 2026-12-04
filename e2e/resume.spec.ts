// A session that failed is continued from where it stopped. Failure is injected through
// `window.__zibbyCouncilBreak` in the kit mock (see src/zibbyMock.ts).
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { chooseReferee, chooseSeat, form, question, startButton, twoModels } from "./session.ts";

type BreakHandle = {
  setBroken: (value: boolean) => Promise<void>;
  answers: () => Promise<number>;
};

/** From the third first-round answer on, refuse while `broken` is true. */
async function armBreak(page: Page): Promise<BreakHandle> {
  await page.addInitScript(() => {
    (window as unknown as { __zibbyCouncilBreak: { broken: boolean; answers: number } }).__zibbyCouncilBreak = {
      broken: true,
      answers: 0,
    };
  });
  return {
    setBroken: (value) =>
      page.evaluate((broken) => {
        (window as unknown as { __zibbyCouncilBreak: { broken: boolean } }).__zibbyCouncilBreak.broken = broken;
      }, value),
    answers: () =>
      page.evaluate(() => (window as unknown as { __zibbyCouncilBreak: { answers: number } }).__zibbyCouncilBreak.answers),
  };
}

async function startFailedSession(page: Page) {
  await twoModels(page);
  const handle = await armBreak(page);
  await page.goto("/");
  await expect(form(page)).toBeVisible();
  await question(page).fill("Close the main street on weekends?");
  for (const n of [0, 1, 2]) await chooseSeat(page, n, /Claude Haiku|GPT-5/);
  await chooseReferee(page, /No referee/);
  await startButton(page).click();
  await page.getByRole("button", { name: "Skip animation" }).click({ timeout: 5_000 }).catch(() => undefined);
  await expect(page.locator(".result").getByRole("alert")).toBeVisible({ timeout: 60_000 });
  return handle;
}

test.describe("continue a failed session", () => {
  test("Continue runs only what is missing and finishes the same session", async ({ page }) => {
    test.setTimeout(120_000);
    const handle = await startFailedSession(page);
    await expect(page.getByRole("heading", { name: /Finished answers \(2\/3\)/ })).toBeVisible();
    const answersBefore = await handle.answers();

    await handle.setBroken(false);
    await page.locator(".result").getByRole("button", { name: "Continue" }).click();
    await expect(page.locator(".result .result-winner")).toBeVisible({ timeout: 60_000 });
    await expect(page.locator(".result").getByRole("alert")).toHaveCount(0);
    expect((await handle.answers()) - answersBefore).toBe(1);

    await page.getByRole("button", { name: "History", exact: true }).click();
    const rows = page.locator("dialog.hd[open] li.hd__row");
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).not.toContainText("did not finish");
  });

  test("after a reload Continue finishes without asking for a visitor key", async ({ page }) => {
    test.setTimeout(120_000);
    const handle = await startFailedSession(page);
    await handle.setBroken(false);
    await page.reload();
    // Reload clears the in-page break object; keep it healthy for the continued calls.
    await page.evaluate(() => {
      (window as unknown as { __zibbyCouncilBreak: { broken: boolean; answers: number } }).__zibbyCouncilBreak = {
        broken: false,
        answers: 0,
      };
    });
    await page.getByRole("button", { name: "History", exact: true }).click();
    const rows = page.locator("dialog.hd[open] li.hd__row");
    await expect(rows).toHaveCount(1);
    await rows.first().getByRole("button", { name: /Close the main street on weekends/ }).click();
    await page.locator(".result").getByRole("button", { name: "Continue" }).click();
    await expect(page.locator("dialog[open]").filter({ hasText: "Enter the API key" })).toHaveCount(0);
    await expect(page.locator(".result .result-winner")).toBeVisible({ timeout: 60_000 });
  });

  test("screenshots of the Continue button", async ({ page }) => {
    const shots = process.env.E2E_SHOTS;
    test.skip(!shots, "E2E_SHOTS is not set");
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await startFailedSession(page);
    const resume = page.locator(".result").getByRole("button", { name: "Continue" });
    await expect(resume).toBeVisible();
    for (const [name, size] of [
      ["desktop", { width: 1440, height: 900 }],
      ["mobile", { width: 390, height: 844 }],
    ] as const) {
      await page.setViewportSize(size);
      await page.screenshot({ path: `${shots}/resume-continue-${name}.png`, fullPage: true });
    }
  });
});
