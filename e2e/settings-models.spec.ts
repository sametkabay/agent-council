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

  test("Data tab has no Keys block; export has no secrets; key-bearing import is refused", async ({ page }) => {
    const dialog = await openModels(page);
    await dialog.getByRole("tab", { name: "Data" }).click();
    await expect(dialog.getByText(/^Keys$/)).toHaveCount(0);
    await expect(dialog.getByRole("button", { name: "Forget all keys" })).toHaveCount(0);
    await dialog.getByRole("button", { name: "Export" }).click();
    const dump = await dumpIndexedDb(page);
    expect(dump).not.toMatch(/sk-[A-Za-z0-9]/);

    await dialog.locator('[data-testid="data-import-input"]').setInputFiles({
      name: "bad.json",
      mimeType: "application/json",
      buffer: Buffer.from(
        JSON.stringify({
          format: "agent-council/models",
          version: 1,
          includesKeys: false,
          models: [{ label: "x", provider: "openai", model: "m", apiKey: "sk-test-0000" }],
        }),
      ),
    });
    await expect(dialog.getByText("The file has a key-like value, so it was refused.")).toBeVisible();
  });

  test("Models tab has no serious axe findings", async ({ page }) => {
    await openModels(page);
    const results = await new AxeBuilder({ page }).include("dialog.settings").analyze();
    expect(results.violations.filter((v) => v.impact === "critical" || v.impact === "serious")).toEqual([]);
  });
});

test.describe("layout", () => {
  test.use({ viewport: { width: 360, height: 740 } });

  test("the Models tab and its Zibby form do not scroll sideways at 360 px", async ({ page }) => {
    const dialog = await openModels(page);
    const overflow = () =>
      page.evaluate(() => {
        const root = document.documentElement;
        const body = document.querySelector("dialog.settings .dialog__body") ?? document.querySelector("dialog.settings");
        return { page: root.scrollWidth - root.clientWidth, dialog: body ? body.scrollWidth - body.clientWidth : 0 };
      });
    expect(await overflow()).toEqual({ page: 0, dialog: 0 });
    await dialog.getByRole("button", { name: /^Add model$/ }).click();
    expect(await overflow()).toEqual({ page: 0, dialog: 0 });
    await expect(dialog.getByLabel("API key", { exact: true })).toHaveCount(0);
    expect(await overflow()).toEqual({ page: 0, dialog: 0 });
  });
});

test.describe("tab strip at 390 px", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("all four Settings tabs fit the strip, none is cut off", async ({ page }) => {
    const dialog = await openModels(page);
    const list = dialog.getByRole("tablist");
    const box = await list.boundingBox();
    expect(box).not.toBeNull();
    for (const name of ["General", "Models", "Data", "About"]) {
      const tab = await dialog.getByRole("tab", { name }).boundingBox();
      expect(tab, name).not.toBeNull();
      expect(tab!.x, name).toBeGreaterThanOrEqual(box!.x - 0.5);
      expect(tab!.x + tab!.width, name).toBeLessThanOrEqual(box!.x + box!.width + 0.5);
    }
  });
});

for (const theme of ["light", "dark"] as const) {
  test.describe(`contrast, ${theme}`, () => {
    test("catalog list and the add form are axe-clean", async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme });
      const dialog = await openModels(page);
      const scan = async () => {
        const result = await new AxeBuilder({ page })
          .include("dialog.settings")
          .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
          .analyze();
        return result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
      };
      expect(await scan()).toEqual([]);
      await dialog.getByRole("button", { name: /^Add model$/ }).click();
      await expect(dialog.getByText(/Pick a Zibby catalog model/i)).toBeVisible();
      expect(await scan()).toEqual([]);
      await dialog.getByRole("button", { name: "Cancel" }).click();
      await dialog.getByRole("tab", { name: "Data" }).click();
      expect(await scan()).toEqual([]);
    });
  });
}
