// A session that failed is continued from where it stopped: the same row in History, the answers that
// finished are not asked again, and a key that is gone after a reload is asked for before it goes on.
// The provider is a stand-in inside the page; nothing leaves the preview.
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { FAKE_KEY } from "./helpers.ts";
import { chooseReferee, chooseSeat, form, mockCouncil, question, startButton, twoModels } from "./session.ts";

const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET, POST, OPTIONS" };

/** From the third first-round answer on (its retries too) a call is refused with a 400 while `state.broken` is set; the rest is answered by `mockCouncil`. */
async function breakThirdAnswer(page: Page) {
  const state = { broken: true, answers: 0 };
  await page.route("https://api.openai.com/**", async (route) => {
    const body = route.request().postData() ?? "";
    if (route.request().method() === "POST" && body.includes("Write your own answer")) {
      state.answers += 1;
      if (state.broken && state.answers >= 3) {
        return route.fulfill({
          status: 400,
          headers: { ...cors, "content-type": "application/json" },
          body: JSON.stringify({ error: { message: "model not found" } }),
        });
      }
    }
    return route.fallback();
  });
  return state;
}

async function startFailedSession(page: Page) {
  await twoModels(page);
  await mockCouncil(page);
  const state = await breakThirdAnswer(page);
  await page.goto("/");
  await expect(form(page)).toBeVisible();
  await question(page).fill("Close the main street on weekends?");
  for (const n of [0, 1, 2]) await chooseSeat(page, n, /gpt-x/);
  await chooseReferee(page, /No referee/);
  await startButton(page).click();
  // The key is gone after `twoModels` (a fresh tab): the prompt comes first.
  const needsKey = page.locator(".error-summary").getByRole("button", { name: "Enter the key" });
  if (await needsKey.isVisible().catch(() => false)) {
    await needsKey.click();
    const dialog = page.locator("dialog[open]").filter({ hasText: "Enter the API key" });
    await dialog.getByLabel("API key", { exact: true }).fill(FAKE_KEY);
    await dialog.getByRole("button", { name: "Save and start" }).click();
  }
  await page.getByRole("button", { name: "Skip animation" }).click({ timeout: 5_000 }).catch(() => undefined);
  await expect(page.locator(".result").getByRole("alert")).toBeVisible({ timeout: 60_000 });
  return state;
}

test.describe("continue a failed session", () => {
  test("Continue runs only what is missing and finishes the same session", async ({ page }) => {
    test.setTimeout(120_000);
    const state = await startFailedSession(page);
    await expect(page.getByRole("heading", { name: /Finished answers \(2\/3\)/ })).toBeVisible();
    const answersBefore = state.answers;

    state.broken = false;
    await page.locator(".result").getByRole("button", { name: "Continue" }).click();
    await expect(page.locator(".result .result-winner")).toBeVisible({ timeout: 60_000 });
    await expect(page.locator(".result").getByRole("alert")).toHaveCount(0);
    // One answer was asked again, not three.
    expect(state.answers - answersBefore).toBe(1);

    // One row in History, and it is a finished session.
    await page.getByRole("button", { name: "History", exact: true }).click();
    const rows = page.locator("dialog.hd[open] li.hd__row");
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).not.toContainText("did not finish");
  });

  test("after a reload the missing key is asked for, then it goes on", async ({ page }) => {
    test.setTimeout(120_000);
    const state = await startFailedSession(page);
    state.broken = false;
    // A reload: the page is new and the key (kept for this tab only) is gone, the session is in History.
    await page.reload();
    await page.evaluate(() => sessionStorage.clear());
    await page.reload();
    await page.getByRole("button", { name: "History", exact: true }).click();
    const rows = page.locator("dialog.hd[open] li.hd__row");
    await expect(rows).toHaveCount(1);
    // On a narrow screen the labelled Open button is hidden; the row's main control is the question.
    await rows.first().getByRole("button", { name: /Close the main street on weekends/ }).click();
    await page.locator(".result").getByRole("button", { name: "Continue" }).click();

    const dialog = page.locator("dialog[open]").filter({ hasText: "Enter the API key" });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel("API key", { exact: true }).fill(FAKE_KEY);
    await dialog.getByRole("button", { name: "Save and continue" }).click();
    await expect(page.locator(".result .result-winner")).toBeVisible({ timeout: 60_000 });
  });

  // Set `E2E_SHOTS=<dir>` to keep screenshots of the failed result and of its replay toolbar (desktop and phone).
  test("screenshots of the Continue button", async ({ page }) => {
    const shots = process.env.E2E_SHOTS;
    test.skip(!shots, "E2E_SHOTS is not set");
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await startFailedSession(page);
    const resume = page.locator(".result").getByRole("button", { name: "Continue" });
    await expect(resume).toBeVisible();
    for (const [name, size] of [["desktop", { width: 1440, height: 900 }], ["mobile", { width: 390, height: 844 }]] as const) {
      await page.setViewportSize(size);
      await expect(resume).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
      await page.screenshot({ path: `${shots}/failed-result-${name}.png`, fullPage: true });
    }
    await page.locator(".result").getByRole("button", { name: "Open the call" }).click();
    await expect(page.locator(".rv")).toBeVisible();
    for (const [name, size] of [["mobile", { width: 390, height: 844 }], ["desktop", { width: 1440, height: 900 }]] as const) {
      await page.setViewportSize(size);
      await expect(page.locator(".rp-resume").filter({ visible: true })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
      await page.screenshot({ path: `${shots}/failed-replay-${name}.png`, fullPage: true });
    }
  });
});
