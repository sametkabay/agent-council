// The new-session composer (the first half of E6/E7 in the spec). No model is typed; providers are mocked.
import { expect, test } from "./fixtures.ts";
import { dumpIndexedDb, FAKE_KEY, mockProvider, seedPrefs } from "./helpers.ts";
import { chooseReferee, chooseSeat, form, open, question, seat, startButton, twoModels } from "./session.ts";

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

  test("the seat and referee lists are opaque alike, and the ⌘↵ cap is for a fine pointer only (B19, B28)", async ({ page, isMobile }) => {
    await twoModels(page);
    await page.goto("/");
    const alpha = () =>
      page.locator(".floating").evaluate((panel) => {
        const parts = getComputedStyle(panel).backgroundColor.match(/[\d.]+/g) ?? [];
        return parts.length === 4 ? Number(parts[3]) : 1;
      });
    await open(seat(page, 0));
    expect(await alpha()).toBe(1);
    await page.keyboard.press("Escape");
    await expect(page.locator(".floating")).toHaveCount(0);
    await open(page.locator("#setup-referee"));
    expect(await alpha()).toBe(1);
    await page.keyboard.press("Escape");

    const cap = startButton(page).locator("kbd");
    if (isMobile) {
      await expect(cap).toBeHidden();
    } else {
      await expect(cap).toBeVisible();
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(cap).toBeHidden();
    }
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
