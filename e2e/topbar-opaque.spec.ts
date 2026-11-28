// AGE-107: on a phone the top bar is opaque in both themes, and the inspector tab strip sticks just below it, not inside it.
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";

async function openSampleInspector(page: Page): Promise<void> {
  await page.goto("/");
  await page.getByRole("button", { name: "History", exact: true }).click();
  const drawer = page.locator("dialog.hd[open]");
  await expect(drawer).toHaveCSS("opacity", "1");
  await drawer.getByRole("button", { name: /Sample record/ }).click();
  await expect(page.locator(".rv")).toBeVisible();
  await page.getByRole("tab", { name: "Inspector" }).click();
  await expect(page.getByText("Calls (")).toBeVisible();
}

/** Alpha of the computed background colour: 1 for `rgb(...)`, the fourth channel for `rgba(...)`. */
const alphaOf = (colour: string): number => {
  const parts = colour.match(/[\d.]+/g)?.map(Number) ?? [];
  return colour.startsWith("rgba") || colour.startsWith("color(") ? (parts.length > 3 ? (parts[parts.length - 1] ?? 1) : 1) : 1;
};

for (const scheme of ["light", "dark"] as const) {
  test.describe(`AGE-107 · phone, ${scheme}`, () => {
    test.use({ viewport: { width: 390, height: 844 }, colorScheme: scheme });

    test("the top bar is opaque and the scrolled inspector tab strip sits below it", async ({ page }) => {
      await openSampleInspector(page);
      const bar = page.locator("header.topbar");
      const tabs = page.locator(".rv-tabs").first();

      const style = await bar.evaluate((el) => {
        const css = getComputedStyle(el);
        return { background: css.backgroundColor, filter: css.backdropFilter };
      });
      expect(alphaOf(style.background)).toBe(1);
      expect(style.filter).toBe("none");

      // Scroll the page as far as it goes: the strip must stop at the bottom edge of the bar, never under it.
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      const barBox = await bar.boundingBox();
      const tabsBox = await tabs.boundingBox();
      expect(barBox && tabsBox).toBeTruthy();
      if (!barBox || !tabsBox) return;
      expect(tabsBox.y).toBeGreaterThanOrEqual(barBox.y + barBox.height - 0.5);
      const zs = await page.evaluate(() => {
        const z = (selector: string) => Number(getComputedStyle(document.querySelector(selector) as Element).zIndex);
        return { bar: z("header.topbar"), tabs: z(".rv-tabs") };
      });
      expect(zs.bar).toBeGreaterThan(zs.tabs);
    });

    test("the top bar is opaque on the home screen too", async ({ page }) => {
      await page.goto("/");
      const background = await page.locator("header.topbar").evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(alphaOf(background)).toBe(1);
    });
  });
}
