import type { Locator, Page } from "@playwright/test";
import { expect, PREFS_KEY } from "./fixtures.ts";

export const settingsDialog = (page: Page): Locator => page.locator("dialog.settings");

/** Waits until the open animation is done, so nothing is measured mid-transition. */
export async function settingsOpen(page: Page): Promise<Locator> {
  const dialog = settingsDialog(page);
  await expect(dialog).toHaveAttribute("open", "");
  await expect(dialog).toHaveCSS("opacity", "1");
  return dialog;
}

export async function seedPrefs(page: Page, prefs: Record<string, unknown>): Promise<void> {
  await page.evaluate(([key, value]) => localStorage.setItem(key as string, JSON.stringify(value)), [PREFS_KEY, prefs]);
}

export async function storedPrefs(page: Page): Promise<Record<string, unknown>> {
  return page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "{}") as Record<string, unknown>, PREFS_KEY);
}

export const rootAttr = (page: Page, name: string): Promise<string | null> =>
  page.evaluate((attr) => document.documentElement.getAttribute(attr), name);
