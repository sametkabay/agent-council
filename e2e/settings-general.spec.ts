// E3: Settings → General. Language, theme and their persistence, and the first paint.
import { expect, test } from "./fixtures.ts";
import { LANGUAGES } from "../src/i18n/languages.ts";
import { pickLanguage, rootAttr, savedLanguage, seedPrefs, settingsDialog, settingsOpen, storedPrefs } from "./helpers.ts";

test.describe("Settings → General (language)", () => {
  test.describe("Turkish browser, first visit", () => {
    test.use({ locale: "tr-TR" });

    test("opens in English: the browser's language is not read", async ({ page }) => {
      await page.goto("/");
      expect(await rootAttr(page, "lang")).toBe("en");
      await expect(page.getByRole("button", { name: "Settings", exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "Ayarlar", exact: true })).toHaveCount(0);
    });
  });

  test.describe("Turkish saved", () => {
    test.use({ locale: "tr-TR" });
    test.beforeEach(async ({ page }) => savedLanguage(page, "tr"));

    test("the top bar has no language or theme button; the dropdown switches TR → EN at once", async ({ page }) => {
      await page.goto("/");
      expect(await rootAttr(page, "lang")).toBe("tr");

      const bar = page.locator("header.topbar");
      await expect(bar.getByRole("button", { name: /^(TR|EN|Light|Dark|Açık|Koyu)$/ })).toHaveCount(0);

      await page.getByRole("button", { name: "Ayarlar", exact: true }).click();
      const dialog = await settingsOpen(page);
      await expect(dialog.getByRole("tab", { name: "Genel" })).toHaveAttribute("aria-selected", "true");
      await expect(dialog.getByRole("combobox", { name: "Dil" })).toContainText("Türkçe");

      await pickLanguage(page, dialog, "English");
      // No reload: the open dialog and the top bar now speak English.
      await expect(page.getByRole("button", { name: "Settings", exact: true })).toBeVisible();
      await expect(dialog.getByRole("tab", { name: "General" })).toBeVisible();
      expect(await rootAttr(page, "lang")).toBe("en");
      await expect(settingsDialog(page)).toHaveAttribute("open", "");
      expect((await storedPrefs(page)).locale).toBe("en");
    });
  });

  test("the dropdown lists the ten languages by their own names, and each one applies at once and survives a reload", async ({ page }) => {
    await page.goto("/#settings/general");
    const dialog = await settingsOpen(page);
    expect(await rootAttr(page, "lang")).toBe("en");
    await expect(dialog.getByRole("radiogroup", { name: "Language" })).toHaveCount(0);

    await dialog.getByRole("combobox", { name: "Language" }).click();
    await expect(page.getByRole("option")).toHaveText(LANGUAGES.map((language) => language.label));
    await page.keyboard.press("Escape");
    await expect(settingsDialog(page)).toHaveAttribute("open", "");

    for (const language of LANGUAGES) {
      await dialog.getByRole("combobox").click();
      await page.getByRole("option", { name: language.label, exact: true }).click();
      // A language other than English is a small chunk that loads on first pick; the page switches when it is in.
      await expect(page.locator("html")).toHaveAttribute("lang", language.code);
      await expect.poll(async () => (await storedPrefs(page)).locale, language.code).toBe(language.code);
      await expect(dialog.getByRole("combobox")).toContainText(language.label);
    }

    // The last one stays after a reload.
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("lang", "ru");
    await page.goto("/#settings/general");
    await expect(settingsDialog(page).getByRole("combobox")).toContainText("Русский");
    // The saved language is in place on the first paint of the app, not after a flash of English.
    await expect(page.getByRole("button", { name: "Настройки", exact: true })).toBeVisible();
  });
});

test.describe("Settings → General (tab highlight)", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("follows the selected tab when a language switch changes its width", async ({ page }) => {
    await page.goto("/#settings/general");
    const dialog = await settingsOpen(page);
    await dialog.getByRole("combobox").click();
    await page.getByRole("option", { name: "Deutsch", exact: true }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", "de");

    const tab = dialog.getByRole("tab", { selected: true });
    await expect
      .poll(async () => {
        const highlight = await dialog.locator(".tabs__indicator").boundingBox();
        const selected = await tab.boundingBox();
        return Math.abs((highlight?.width ?? 0) - (selected?.width ?? 0));
      })
      .toBeLessThan(1);
  });
});

test.describe("Settings → General (theme)", () => {
  test("Light, Dark and System apply at once", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/#settings/general");
    const dialog = await settingsOpen(page);
    await page.evaluate(() => Object.assign(window, { __marker: 1 }));

    await dialog.getByRole("radio", { name: "Dark" }).click();
    expect(await rootAttr(page, "data-theme")).toBe("dark");
    expect(await rootAttr(page, "data-theme-pref")).toBe("dark");
    await dialog.getByRole("radio", { name: "Light" }).click();
    expect(await rootAttr(page, "data-theme")).toBe("light");

    // System follows the OS in both directions, still without a reload.
    const themeGroup = dialog.getByRole("radiogroup", { name: "Theme" });
    await themeGroup.getByRole("radio", { name: "System" }).click();
    expect(await rootAttr(page, "data-theme-pref")).toBe("system");
    expect(await rootAttr(page, "data-theme")).toBe("light");
    await page.emulateMedia({ colorScheme: "dark" });
    await expect.poll(() => rootAttr(page, "data-theme")).toBe("dark");
    await page.emulateMedia({ colorScheme: "light" });
    await expect.poll(() => rootAttr(page, "data-theme")).toBe("light");

    expect(await page.evaluate(() => (window as unknown as { __marker?: number }).__marker)).toBe(1);
  });

  test("language and theme survive a reload", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/");
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    const dialog = await settingsOpen(page);
    await pickLanguage(page, dialog, "Türkçe");
    await dialog.getByRole("radio", { name: "Koyu" }).click();
    await page.keyboard.press("Escape");
    await expect(settingsDialog(page)).not.toHaveAttribute("open", "");
    await page.reload();

    expect(await rootAttr(page, "lang")).toBe("tr");
    expect(await rootAttr(page, "data-theme")).toBe("dark");
    await page.getByRole("button", { name: "Ayarlar", exact: true }).click();
    const again = await settingsOpen(page);
    await expect(again.getByRole("combobox", { name: "Dil" })).toContainText("Türkçe");
    await expect(again.getByRole("radio", { name: "Koyu" })).toHaveAttribute("aria-checked", "true");
  });

  test("a stored theme is on <html> before the first paint, whatever the OS says", async ({ page }) => {
    await page.addInitScript(() => {
      // <html> does not exist yet when init scripts run, so watch the document and sample on every change.
      const seen: string[] = [];
      const sample = () => {
        const theme = document.documentElement?.dataset.theme;
        if (theme) seen.push(theme);
      };
      new MutationObserver(sample).observe(document, { attributes: true, childList: true, subtree: true });
      document.addEventListener("DOMContentLoaded", sample);
      requestAnimationFrame(function frame() {
        sample();
        requestAnimationFrame(frame);
      });
      Object.assign(window, { __themes: seen });
    });
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/");
    await seedPrefs(page, { locale: "en", theme: "dark", motion: "system", shortcuts: true });
    await page.reload();

    const seen = await page.evaluate(() => (window as unknown as { __themes: string[] }).__themes);
    // Never light, not even for a frame: the inline script in <head> decided before any paint.
    expect(seen.length).toBeGreaterThan(0);
    expect(new Set(seen)).toEqual(new Set(["dark"]));
    const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(bg).not.toBe("rgb(255, 255, 255)");
  });

  test("with no stored choice the page follows the OS from the first paint", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/");
    expect(await rootAttr(page, "data-theme")).toBe("dark");
    expect(await rootAttr(page, "data-theme-pref")).toBe("system");
  });

  test("Reduce motion is written to <html> and remembered", async ({ page }) => {
    await page.goto("/#settings/general");
    const dialog = await settingsOpen(page);
    await dialog.getByRole("radiogroup", { name: "Motion" }).getByRole("radio", { name: "Reduce" }).click();
    expect(await rootAttr(page, "data-motion")).toBe("reduce");
    await page.reload();
    expect(await rootAttr(page, "data-motion")).toBe("reduce");
  });

  test("fonts come from the bundle", async ({ page }) => {
    await page.goto("/");
    const loaded = await page.evaluate(async () => {
      await document.fonts.ready;
      return document.fonts.check('16px "Inter Variable"');
    });
    expect(loaded).toBe(true);
  });
});
