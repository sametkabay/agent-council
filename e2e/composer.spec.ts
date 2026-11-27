// E6, E7: the new-session composer, and the live stage and result. No model is typed; providers are mocked.
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { addModel, dumpIndexedDb, FAKE_KEY, mockProvider, seedPrefs, watchLayoutShift } from "./helpers.ts";

const form = (page: Page) => page.getByRole("form", { name: "What do you want to ask the council?" });
const question = (page: Page) => page.locator("#setup-question");
const startButton = (page: Page) => page.getByRole("button", { name: /Start the council/ });
const seat = (page: Page, n: number) => page.locator(`#seat-chip-${n}`);

/** A floating list closes when the page scrolls behind it, so the trigger is brought into view before it is pressed. */
async function open(trigger: Locator) {
  await trigger.evaluate(
    (element) =>
      new Promise<void>((resolve) => {
        element.scrollIntoView({ block: "center", behavior: "instant" });
        // The scroll event is delivered with the next frame; let it pass before the press.
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
  await trigger.click();
}

/**
 * Picks an option of the list that is open. The click is dispatched on the option: Playwright's own
 * scroll-into-view moves the page behind a fixed panel in WebKit, which closes the panel.
 */
async function pickOption(page: Page, name: string | RegExp) {
  await page.getByRole("option", { name }).dispatchEvent("click");
}

async function chooseSeat(page: Page, n: number, label: string | RegExp) {
  await open(seat(page, n));
  await pickOption(page, label);
}

async function chooseReferee(page: Page, name: string | RegExp) {
  await open(page.locator("#setup-referee"));
  await pickOption(page, name);
}

/** Two models in the library, then a fresh tab: the composer is the home screen, the keys are gone. */
async function twoModels(page: Page) {
  await addModel(page, "OpenAI", "gpt-x");
  await addModel(page, "Anthropic", "claude-y");
  await page.evaluate(() => sessionStorage.clear());
}

test.describe("E6 · the composer", () => {
  test("no model is typed: seats come from the library, the referee starts unchosen and blocks the start", async ({ page }) => {
    await twoModels(page);
    await page.goto("/");
    await expect(form(page)).toBeVisible();
    // The only text field is the question, and nothing is red on load.
    await expect(page.locator("form.composer input:not([type=hidden]), form.composer textarea")).toHaveCount(1);
    await expect(page.locator(".error-summary")).toHaveCount(0);
    await expect(page.locator("#setup-referee")).toContainText("Choose…");

    await question(page).fill("Which one should we pick?");
    await chooseSeat(page, 0, /GPT|gpt-x/);
    await chooseSeat(page, 1, /claude-y/);
    await chooseSeat(page, 2, /gpt-x/);
    await startButton(page).click();
    const summary = page.locator(".error-summary");
    await expect(summary).toBeVisible();
    await expect(summary).toContainText(/referee/i);
    await expect(page.getByRole("list", { name: "Progress of the council" })).toHaveCount(0);
  });

  test("a model without a key: the summary offers the key, and saving it starts the council", async ({ page }) => {
    const seen = await mockProvider(page, "https://api.openai.com/**", () => ({ json: { choices: [{ message: { content: "{}" } }] } }));
    await twoModels(page);
    await page.goto("/");
    await question(page).fill("Which one should we pick?");
    for (const n of [0, 1, 2]) await chooseSeat(page, n, /gpt-x/);
    await chooseReferee(page, /No referee/);
    await startButton(page).click();
    await page.locator(".error-summary").getByRole("button", { name: "Enter the key" }).click();
    const dialog = page.locator("dialog[open]").filter({ hasText: "Enter the API key" });
    await dialog.getByLabel("API key", { exact: true }).fill(FAKE_KEY);
    await dialog.getByRole("button", { name: "Save and start" }).click();
    await expect(page.getByRole("list", { name: "Progress of the council" })).toBeVisible();
    await expect.poll(() => seen.length).toBeGreaterThan(0);
    expect(seen[0]!.headers.authorization).toBe(`Bearer ${FAKE_KEY}`);
  });

  test("the last choice comes back after a reload, and Ctrl/⌘+Enter submits the form", async ({ page, isMobile }) => {
    test.skip(isMobile, "a keyboard shortcut");
    await mockProvider(page, "https://api.openai.com/**", () => ({ json: { choices: [{ message: { content: "{}" } }] } }));
    await twoModels(page);
    await page.goto("/");
    await question(page).fill("Which one should we pick?");
    for (const n of [0, 1, 2]) await chooseSeat(page, n, /gpt-x/);
    await chooseReferee(page, /No referee/);
    // The record is written a moment after the choice; reloading earlier would race it.
    await expect.poll(() => dumpIndexedDb(page)).toContain('"referee":"none"');
    await page.reload();
    await expect(seat(page, 0)).toContainText("gpt-x");
    await expect(page.locator("#setup-referee")).toContainText("No referee");
    await expect(page.getByText("your last choice").first()).toBeVisible();
    await expect(question(page)).toHaveValue("");

    // The keys are gone with the tab, so submitting by keyboard reaches the same key summary as the button.
    await question(page).fill("Again?");
    await question(page).press("ControlOrMeta+Enter");
    await expect(page.locator(".error-summary")).toBeVisible();
  });

  test("single-key shortcuts work outside the question and can be turned off in General", async ({ page, isMobile }) => {
    test.skip(isMobile, "a keyboard shortcut");
    await twoModels(page);
    await page.goto("/");
    await expect(form(page)).toBeVisible();
    await page.locator("body").press("?");
    await expect(page.getByRole("table")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("table")).toHaveCount(0);
    await question(page).focus();
    await page.keyboard.press("h");
    await expect(question(page)).toHaveValue("h");
    await question(page).fill("");
    await question(page).blur();

    await seedPrefs(page, { shortcuts: false });
    await page.reload();
    await expect(form(page)).toBeVisible();
    await page.locator("body").press("h");
    await expect(page.getByText("Saved sessions")).toHaveCount(0);
    await page.locator("body").press("ControlOrMeta+,");
    await expect(page.locator("dialog.settings")).toHaveAttribute("open", "");
  });
});

test.describe("E7 · the live stage and the result", () => {
  test("the demo shows the steps, the footer and the stage, and ends on the result screen without layout shift", async ({ page }) => {
    await twoModels(page);
    const cls = await watchLayoutShift(page);
    await page.goto("/");
    await expect(form(page)).toBeVisible();
    await page.getByRole("button", { name: "Play the demo (no keys)" }).click();
    await expect(page.getByRole("list", { name: "Progress of the council" })).toBeVisible();
    await expect(page.locator(".cs")).toBeVisible();
    await expect(page.locator(".rf")).toContainText(/\d/);
    // Skipping only shortens the show; the result is the same.
    await page.getByRole("button", { name: "Skip animation" }).click();
    await expect(page.locator(".result")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole("button", { name: /New session/ }).first()).toBeVisible();
    expect(await cls()).toBeLessThan(0.1);
  });
});
