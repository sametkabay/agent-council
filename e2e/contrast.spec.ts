// Acceptance: axe finds no contrast violation in either theme, on the home screen and in Settings.
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { settingsOpen } from "./helpers.ts";

const contrast = (page: Page) => new AxeBuilder({ page }).withRules(["color-contrast"]).analyze();
const shell = (page: Page) =>
  new AxeBuilder({ page }).include("header.topbar").include("dialog.settings").withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();

for (const theme of ["light", "dark"] as const) {
  test.describe(`${theme} theme`, () => {
    test.beforeEach(async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme });
    });

    test("home screen: no contrast violations", async ({ page }) => {
      // Ambient home is not reachable on Zibby (catalog seeds); scan the ready composer instead.
      await page.goto("/");
      expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe(theme);
      await expect(page.getByRole("form", { name: "What do you want to ask the council?" })).toBeVisible();
      const result = await contrast(page);
      expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
    });

    for (const tab of ["general", "models", "data", "about"]) {
      test(`Settings → ${tab}: no contrast violations, and the shell is axe-clean`, async ({ page }) => {
        await page.goto(`/#settings/${tab}`);
        await settingsOpen(page);
        const c = await contrast(page);
        // The scan must have looked at something inside the dialog, or "no violations" proves nothing.
        const checked = c.passes.find((rule) => rule.id === "color-contrast")?.nodes ?? [];
        const targets = checked.map((node) => node.target.join(" "));
        const inside = await page.evaluate(
          (selectors) => selectors.some((selector) => document.querySelector(selector)?.closest("dialog.settings")),
          targets,
        );
        expect(inside).toBe(true);
        expect(c.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
        const all = await shell(page);
        expect(all.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
      });
    }
  });
}
