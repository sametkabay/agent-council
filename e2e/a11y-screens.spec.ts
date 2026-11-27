// E12: an axe scan of every screen of the app, in both themes. No serious or critical violation.
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { settingsOpen } from "./helpers.ts";
import { mockCouncil, pressReplay, runCouncil, twoModels } from "./session.ts";

const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/** Lets every running transition finish, so a half-faded card is not scanned as if it were final. */
async function settled(page: Page): Promise<void> {
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished)));
  // Motion drives some fades from script, which getAnimations() cannot see.
  await page.waitForTimeout(1200);
}

async function serious(page: Page): Promise<string[]> {
  await settled(page);
  const result = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  return result.violations
    .filter((violation) => violation.impact === "serious" || violation.impact === "critical")
    .map((violation) => `${violation.id} (${violation.impact}): ${violation.nodes.map((node) => `${node.target.join(" ")} :: ${node.any.map((c) => c.message).join(" | ")}`).join("; ")}`);
}

for (const theme of ["light", "dark"] as const) {
  test.describe(`E12 · axe, ${theme} theme`, () => {
    test.beforeEach(async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme });
    });

    test("home: the ambient demo and the composer", async ({ page }) => {
      await page.goto("/");
      await expect(page.locator("main")).toBeVisible();
      expect(await serious(page), "ambient home").toEqual([]);

      await twoModels(page);
      await page.goto("/");
      await expect(page.locator("form.composer")).toBeVisible();
      expect(await serious(page), "composer").toEqual([]);
    });

    test("Settings, four tabs", async ({ page }) => {
      for (const tab of ["general", "models", "data", "about"]) {
        await page.goto(`/#settings/${tab}`);
        await settingsOpen(page);
        expect(await serious(page), `Settings → ${tab}`).toEqual([]);
      }
    });

    test("History, replay with the inspector, and the result", async ({ page, viewport }) => {
      test.slow(); // four scans, a whole session, and the settle waits
      await page.goto("/");
      await page.getByRole("button", { name: "History", exact: true }).click();
      await expect(page.locator("dialog.hd[open]")).toHaveCSS("opacity", "1");
      expect(await serious(page), "History, empty").toEqual([]);

      await page.locator("dialog.hd[open]").getByRole("button", { name: /Sample record/ }).click();
      await expect(page.locator(".rv")).toBeVisible();
      const width = viewport?.width ?? 1280;
      if (width >= 768 && width < 1280) await page.getByRole("button", { name: "Inspector", exact: true }).click();
      if (width < 768) await page.getByRole("tab", { name: "Inspector" }).click();
      await pressReplay(page, "To end");
      expect(await serious(page), "replay + inspector").toEqual([]);

      await mockCouncil(page);
      await twoModels(page);
      await runCouncil(page, "Is tea better than coffee?");
      expect(await serious(page), "result").toEqual([]);

      await page.goto("/");
      await page.getByRole("button", { name: "History", exact: true }).click();
      await expect(page.locator("dialog.hd[open] li.hd__row")).toHaveCount(1);
      await expect(page.locator("dialog.hd[open]")).toHaveCSS("opacity", "1");
      expect(await serious(page), "History with a record").toEqual([]);
    });
  });
}
