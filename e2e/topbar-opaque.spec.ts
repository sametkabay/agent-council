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

      // Play the replay to its last step so the page is at its full height, not the short seq 0 view.
      const stepForward = page.getByRole("button", { name: "Step forward", exact: true });
      for (let i = 0; i < 200 && (await stepForward.isEnabled()); i++) await stepForward.click();
      await expect(stepForward).toBeDisabled();

      // Measure the strip where it sits with no scroll. Its document Y is the scroll at which it would reach the bar.
      await page.evaluate(() => window.scrollTo(0, 0));
      const naturalTop = (await tabs.boundingBox())?.y;
      expect(naturalTop).toBeDefined();
      if (naturalTop === undefined) return;

      // Scroll down. The strip must stop at the bottom edge of the bar, never under it.
      await page.evaluate(() => window.scrollTo(0, 700));
      const barBox = await bar.boundingBox();
      const tabsBox = await tabs.boundingBox();
      expect(barBox && tabsBox).toBeTruthy();
      if (!barBox || !tabsBox) return;
      const barBottom = barBox.y + barBox.height;
      // Guard: without sticky, the strip would sit under the bar at this scroll. Otherwise the test proves nothing.
      const scrollY = await page.evaluate(() => window.scrollY);
      expect(naturalTop, "the strip must be under the bar when unstuck").toBeLessThan(scrollY + barBottom);
      expect(Math.abs(tabsBox.y - barBottom)).toBeLessThanOrEqual(1);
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
