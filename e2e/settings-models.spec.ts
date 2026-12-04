// Settings → Models and Data on the Zibby line: catalog seed, no visitor keys.
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { dumpIndexedDb, settingsDialog, settingsOpen } from "./helpers.ts";

const rows = (page: Page) => settingsDialog(page).locator("li.model-row");

async function openModels(page: Page) {
  await page.goto("/#settings/models");
  return settingsOpen(page);
}

test.describe("Models on Zibby", () => {
  test("seeds the catalog with no API key field or key chips", async ({ page }) => {
    const dialog = await openModels(page);
    await expect(rows(page).first()).toBeVisible();
    expect(await rows(page).count()).toBeGreaterThanOrEqual(3);
    await expect(dialog.getByText("Key missing")).toHaveCount(0);
    await dialog.getByRole("button", { name: /^Add model$/ }).click();
    await expect(dialog.getByLabel("API key", { exact: true })).toHaveCount(0);
    await expect(dialog.getByText(/Pick a Zibby catalog model/i)).toBeVisible();
  });

  test("adds another catalog row, survives reload, Undo restores a delete", async ({ page }) => {
    const dialog = await openModels(page);
    const before = await rows(page).count();
    await dialog.getByRole("button", { name: /^Add model$/ }).click();
    await dialog.getByLabel("Display name").fill("My Sonnet");
    await dialog.locator("select").selectOption("claude-sonnet-5");
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(rows(page).filter({ hasText: "My Sonnet" })).toHaveCount(1);
    await expect(rows(page)).toHaveCount(before + 1);

    await page.reload();
    await settingsOpen(page);
    await expect(rows(page).filter({ hasText: "My Sonnet" })).toHaveCount(1);

    const row = rows(page).filter({ hasText: "My Sonnet" }).first();
    await row.getByRole("button", { name: /More actions/ }).click();
    await page.getByRole("button", { name: /Delete/ }).click();
    await expect(rows(page)).toHaveCount(before);
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(rows(page).filter({ hasText: "My Sonnet" })).toHaveCount(1);
  });

  test("closing a form with unsaved changes asks first", async ({ page }) => {
    const dialog = await openModels(page);
    await dialog.getByRole("button", { name: /^Add model$/ }).click();
    await dialog.getByLabel("Display name").fill("Draft");
    await page.keyboard.press("Escape");
    const ask = page.locator("dialog.confirm");
    await expect(ask).toBeVisible();
    await ask.getByRole("button", { name: /Discard/i }).click();
    await expect(dialog.getByRole("list", { name: "Saved models" })).toBeVisible();
  });

  test("Data tab has no Keys block; export has no secrets", async ({ page }) => {
    const dialog = await openModels(page);
    await dialog.getByRole("tab", { name: "Data" }).click();
    await expect(dialog.getByText(/^Keys$/)).toHaveCount(0);
    await expect(dialog.getByRole("button", { name: "Forget all keys" })).toHaveCount(0);
    await dialog.getByRole("button", { name: "Export" }).click();
    const dump = await dumpIndexedDb(page);
    expect(dump).not.toMatch(/sk-[A-Za-z0-9]/);
  });

  test("Models tab has no serious axe findings", async ({ page }) => {
    await openModels(page);
    const results = await new AxeBuilder({ page }).include("dialog.settings").analyze();
    expect(results.violations.filter((v) => v.impact === "critical" || v.impact === "serious")).toEqual([]);
  });
});
