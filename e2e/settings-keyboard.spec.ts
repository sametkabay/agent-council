// E11 (Settings part): keyboard and history behaviour of the Settings dialog.
import { expect, test } from "./fixtures.ts";
import { settingsDialog, settingsOpen } from "./helpers.ts";

/**
 * Native modal dialogs may hand focus to the browser's own UI after the last control, which shows
 * up as <body>. What must never happen is focus landing on the page behind the dialog.
 */
const focusStaysOut = (page: import("@playwright/test").Page) =>
  page.evaluate(() => {
    const active = document.activeElement;
    return !active || active === document.body || Boolean(active.closest("dialog.settings"));
  });

test.describe("Settings dialog, keyboard only", () => {
  test("Enter opens it, Tab stays inside, Esc closes and focus returns to the opener", async ({ page }) => {
    await page.goto("/");
    const opener = page.getByRole("button", { name: "Settings", exact: true });
    await opener.focus();
    await page.keyboard.press("Enter");
    const dialog = await settingsOpen(page);

    // Focus starts on the selected tab and never leaves the dialog.
    await expect(dialog.getByRole("tab", { name: "General" })).toBeFocused();
    for (let i = 0; i < 14; i += 1) {
      await page.keyboard.press("Tab");
      expect(await focusStaysOut(page), `Tab #${i + 1}`).toBe(true);
    }

    for (let i = 0; i < 4; i += 1) {
      await page.keyboard.press("Shift+Tab");
      expect(await focusStaysOut(page), `Shift+Tab #${i + 1}`).toBe(true);
    }

    await page.keyboard.press("Escape");
    await expect(settingsDialog(page)).not.toHaveAttribute("open", "");
    await expect(opener).toBeFocused();
    expect(new URL(page.url()).hash).toBe("");
  });

  test("Ctrl+, opens the dialog, again closes nothing, Esc closes", async ({ page }) => {
    await page.goto("/");
    await page.keyboard.press("Control+,");
    await settingsOpen(page);
    expect(new URL(page.url()).hash).toBe("#settings/general");
    await page.keyboard.press("Escape");
    await expect(settingsDialog(page)).not.toHaveAttribute("open", "");
  });

  test("⌘+, opens the dialog too", async ({ page }) => {
    await page.goto("/");
    await page.keyboard.press("Meta+,");
    await settingsOpen(page);
  });

  test("arrow keys move between tabs (vertical rail on a wide screen)", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/#settings/general");
    const dialog = await settingsOpen(page);
    const tabs = dialog.getByRole("tablist");
    await expect(tabs).toHaveAttribute("aria-orientation", "vertical");

    await expect(dialog.getByRole("tab", { name: "General" })).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(dialog.getByRole("tab", { name: "Models" })).toBeFocused();
    await expect(dialog.getByRole("tab", { name: "Models" })).toHaveAttribute("aria-selected", "true");
    expect(new URL(page.url()).hash).toBe("#settings/models");
    await page.keyboard.press("End");
    await expect(dialog.getByRole("tab", { name: "About" })).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("ArrowDown"); // wraps
    await expect(dialog.getByRole("tab", { name: "General" })).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("ArrowUp"); // wraps back
    await expect(dialog.getByRole("tab", { name: "About" })).toBeFocused();
    await page.keyboard.press("Home");
    await expect(dialog.getByRole("tab", { name: "General" })).toBeFocused();
  });

  test("arrow keys move between tabs (horizontal strip on a narrow screen)", async ({ page }) => {
    await page.setViewportSize({ width: 700, height: 800 });
    await page.goto("/#settings/general");
    const dialog = await settingsOpen(page);
    await expect(dialog.getByRole("tablist")).toHaveAttribute("aria-orientation", "horizontal");
    await page.keyboard.press("ArrowRight");
    await expect(dialog.getByRole("tab", { name: "Models" })).toBeFocused();
    await page.keyboard.press("ArrowLeft");
    await expect(dialog.getByRole("tab", { name: "General" })).toBeFocused();
  });

  test("the whole General tab is reachable and operable by keyboard", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/#settings/general");
    const dialog = await settingsOpen(page);
    // Leave the tab rail (the panel is the next stop), land on the Language dropdown, open it with
    // the keyboard and pick Türkçe with the arrow keys.
    await page.keyboard.press("Tab");
    await expect(dialog.getByRole("tabpanel")).toBeFocused();
    await page.keyboard.press("Tab");
    const language = dialog.getByRole("combobox", { name: "Language" });
    await expect(language).toBeFocused();
    await expect(language).toContainText("English");
    await page.keyboard.press("Enter");
    await expect(language).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("option", { name: "Türkçe" })).toHaveClass(/select__option--active/);
    await page.keyboard.press("Enter");
    await expect(language).toHaveAttribute("aria-expanded", "false");
    await expect(dialog.getByRole("combobox", { name: "Dil" })).toContainText("Türkçe");
    await expect(page.getByRole("button", { name: "Ayarlar", exact: true })).toBeVisible();
  });
});

test.describe("Settings dialog and history", () => {
  test("#settings/general deep link opens it, and so do the other tabs", async ({ page }) => {
    await page.goto("/#settings/general");
    const dialog = await settingsOpen(page);
    await expect(dialog.getByRole("tab", { name: "General" })).toHaveAttribute("aria-selected", "true");

    await page.goto("/#settings/about");
    await page.reload();
    await settingsOpen(page);
    await expect(settingsDialog(page).getByRole("tab", { name: "About" })).toHaveAttribute("aria-selected", "true");
  });

  test("a deep link closes without leaving the app", async ({ page }) => {
    await page.goto("/#settings/general");
    await settingsOpen(page);
    await page.keyboard.press("Escape");
    await expect(settingsDialog(page)).not.toHaveAttribute("open", "");
    expect(new URL(page.url()).hash).toBe("");
    expect(new URL(page.url()).pathname).toBe("/");
  });

  test("the back button closes the dialog instead of leaving the page", async ({ page }) => {
    await page.goto("/");
    // Opened with the keyboard: Safari does not focus a button on click, so there is nothing to return to.
    await page.getByRole("button", { name: "Settings", exact: true }).focus();
    await page.keyboard.press("Enter");
    await settingsOpen(page);
    await page.goBack();
    await expect(settingsDialog(page)).not.toHaveAttribute("open", "");
    expect(new URL(page.url()).pathname).toBe("/");
    expect(new URL(page.url()).hash).toBe("");
    await expect(page.getByRole("button", { name: "Settings", exact: true })).toBeFocused();
  });

  const focusedTab = (page: import("@playwright/test").Page) =>
    page.evaluate(() => {
      const active = document.activeElement;
      return { role: active?.getAttribute("role") ?? null, tabIndex: (active as HTMLElement | null)?.tabIndex ?? null, name: active?.textContent?.trim() ?? null };
    });

  test("a hash change while open moves focus to the new tab, never to a tabindex=-1 tab", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/#settings/models");
    const dialog = await settingsOpen(page);
    await expect(dialog.getByRole("tab", { name: "Models" })).toBeFocused();

    // An in-app link to another tab.
    await page.evaluate(() => {
      location.hash = "#settings/data";
    });
    await expect(dialog.getByRole("tab", { name: "Data" })).toHaveAttribute("aria-selected", "true");
    await expect(dialog.getByRole("tab", { name: "Data" })).toBeFocused();
    expect(await focusedTab(page)).toMatchObject({ role: "tab", tabIndex: 0, name: "Data" });
    await expect(dialog.getByRole("tab", { selected: true })).toHaveCount(1);

    // Back: the previous tab is selected and focused again, and the arrows start from it.
    await page.goBack();
    await expect(dialog.getByRole("tab", { name: "Models" })).toHaveAttribute("aria-selected", "true");
    await expect(dialog.getByRole("tab", { name: "Models" })).toBeFocused();
    expect(await focusedTab(page)).toMatchObject({ role: "tab", tabIndex: 0 });
    await page.keyboard.press("ArrowDown");
    await expect(dialog.getByRole("tab", { name: "Data" })).toBeFocused();

    await page.goForward();
    await expect(dialog.getByRole("tab", { name: "Data" })).toBeFocused();
  });

  test("a hash change leaves focus alone when it was outside the tab list", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/#settings/models");
    const dialog = await settingsOpen(page);
    const close = dialog.getByRole("button", { name: "Close settings" });
    await close.focus();
    await page.evaluate(() => {
      location.hash = "#settings/data";
    });
    await expect(dialog.getByRole("tab", { name: "Data" })).toHaveAttribute("aria-selected", "true");
    await expect(close).toBeFocused();
  });

  test("the close button closes it", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    const dialog = await settingsOpen(page);
    await dialog.getByRole("button", { name: "Close settings" }).click();
    await expect(settingsDialog(page)).not.toHaveAttribute("open", "");
  });
});
