// E10 (shell part): the shell at 360, 768 and 1280 px.
import { expect, test } from "./fixtures.ts";
import { savedLanguage, settingsOpen } from "./helpers.ts";

const SIZES = [
  { width: 360, height: 740 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
];

for (const size of SIZES) {
  test.describe(`${size.width} px`, () => {
    // Turkish words (the longest of the first two languages) come from a saved choice; the browser's language is not read.
    test.use({ viewport: size, locale: "tr-TR" });
    test.beforeEach(async ({ page }) => savedLanguage(page, "tr"));

    test("the page has no horizontal scroll, with or without Settings open", async ({ page }) => {
      await page.goto("/");
      const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(await overflow()).toBeLessThanOrEqual(0);

      const bar = await page.locator("header.topbar").boundingBox();
      expect(bar?.width).toBeLessThanOrEqual(size.width);
      expect(bar?.height).toBeGreaterThanOrEqual(48);
      // Every top-bar button stays on screen.
      for (const button of await page.locator("header.topbar button").all()) {
        const box = await button.boundingBox();
        expect(box && box.x >= 0 && box.x + box.width <= size.width).toBe(true);
      }

      await page.getByRole("button", { name: "Ayarlar", exact: true }).click();
      await settingsOpen(page);
      expect(await overflow()).toBeLessThanOrEqual(0);
    });

    test("the Settings dialog fits its screen", async ({ page }) => {
      await page.goto("/#settings/general");
      const dialog = await settingsOpen(page);
      const box = await dialog.boundingBox();
      expect(box).not.toBeNull();
      if (!box) return;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(size.width + 0.5);
      expect(box.y + box.height).toBeLessThanOrEqual(size.height + 0.5);

      const list = dialog.getByRole("tablist");
      if (size.width < 1024) {
        await expect(list).toHaveAttribute("aria-orientation", "horizontal");
      } else {
        await expect(list).toHaveAttribute("aria-orientation", "vertical");
      }

      if (size.width <= 480) {
        // Phone: a full-screen sheet.
        expect(Math.round(box.width)).toBe(size.width);
        expect(Math.round(box.height)).toBe(size.height);
        // Four tabs do not fit one 360 px row: the strip scrolls, and the selected tab stays in view.
        const strip = await list.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
        expect(strip.scroll).toBeGreaterThan(strip.client);
        await page.keyboard.press("End");
        const about = dialog.getByRole("tab", { name: "Hakkında" });
        await expect(about).toHaveAttribute("aria-selected", "true");
        await expect
          .poll(async () => {
            const [tab, rail] = await Promise.all([about.boundingBox(), list.boundingBox()]);
            return Boolean(tab && rail && tab.x >= rail.x - 1 && tab.x + tab.width <= rail.x + rail.width + 1);
          })
          .toBe(true);
        const scrolled = await list.evaluate((el) => el.scrollLeft);
        expect(scrolled).toBeGreaterThan(0);
      } else {
        // Larger screens: a centred card with room around it.
        expect(box.width).toBeLessThan(size.width);
      }
    });
  });
}
