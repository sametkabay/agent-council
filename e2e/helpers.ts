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

export const FAKE_KEY = "sk-test-0000";

export interface ProviderRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string | null;
}

export interface ProviderReply {
  status?: number;
  json?: unknown;
  /** Abort the request the way a browser reports a CORS block. */
  abort?: boolean;
}

/**
 * Answers the requests a page makes to a provider, preflight included, so the browser's CORS rules
 * still apply to the answer. Returns the requests seen, for assertions.
 */
export async function mockProvider(
  page: Page,
  url: string | RegExp,
  reply: (request: ProviderRequest) => ProviderReply | Promise<ProviderReply>,
): Promise<ProviderRequest[]> {
  const seen: ProviderRequest[] = [];
  const cors = {
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "*",
    "access-control-allow-methods": "GET, POST, OPTIONS",
  };
  await page.route(url, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const info = { url: request.url(), method: request.method(), headers: request.headers(), body: request.postData() };
    seen.push(info);
    const answer = await reply(info);
    if (answer.abort) return route.abort("failed");
    return route.fulfill({
      status: answer.status ?? 200,
      headers: { ...cors, "content-type": "application/json" },
      body: JSON.stringify(answer.json ?? {}),
    });
  });
  return seen;
}

/** Everything in every IndexedDB database of the page, as one string, for leak checks. */
export async function dumpIndexedDb(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const out: unknown[] = [];
    for (const info of await indexedDB.databases()) {
      if (!info.name) continue;
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(info.name as string);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      for (const name of Array.from(db.objectStoreNames)) {
        const rows = await new Promise<unknown[]>((resolve, reject) => {
          const request = db.transaction(name).objectStore(name).getAll();
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        out.push({ store: name, rows });
      }
      db.close();
    }
    return JSON.stringify(out);
  });
}

/**
 * Ensures a library row whose display name is `model` (Zibby seeds the catalog on load).
 * `provider` is kept for call-site compatibility; the form only picks a catalog id.
 * Pass `catalogId` when the seat must bill a specific Zibby model (timing / long-thinking).
 */
export async function addModel(page: Page, _provider: string, model: string, catalogId = "gpt-5"): Promise<void> {
  await page.goto("/#settings/models");
  const dialog = await settingsOpen(page);
  const existing = dialog.locator("li.model-row").filter({ hasText: model });
  if ((await existing.count()) > 0) {
    await page.keyboard.press("Escape");
    return;
  }
  await dialog.getByRole("button", { name: /^Add model$/ }).click();
  await expect(dialog.getByLabel("API key", { exact: true })).toHaveCount(0);
  await dialog.locator("select").selectOption(catalogId).catch(async () => {
    await dialog.locator("select").selectOption({ index: 0 });
  });
  await dialog.getByLabel("Display name").fill(model);
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  // Phone rows shorten the visible label; the toast and the title attribute keep the full name.
  await expect(page.getByText(`Model added: ${model}`)).toBeVisible({ timeout: 10_000 });
  await page.keyboard.press("Escape");
}

/** Starts counting layout shifts that no input caused. Call before `goto`. */
export async function watchLayoutShift(page: Page): Promise<() => Promise<number>> {
  await page.addInitScript(() => {
    const win = window as unknown as { __cls: number };
    win.__cls = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as Array<PerformanceEntry & { value: number; hadRecentInput: boolean }>) {
        if (!entry.hadRecentInput) win.__cls += entry.value;
      }
    }).observe({ type: "layout-shift", buffered: true });
  });
  return () => page.evaluate(() => (window as unknown as { __cls: number }).__cls);
}
