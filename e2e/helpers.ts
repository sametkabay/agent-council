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

/** Opens every page of this test in Turkish: a saved language, since the browser's language is never read. */
export async function savedLanguage(page: Page, locale: string): Promise<void> {
  await page.addInitScript(
    ([key, value]) => {
      if (!localStorage.getItem(key as string)) localStorage.setItem(key as string, JSON.stringify({ locale: value }));
    },
    [PREFS_KEY, locale],
  );
}

/** Picks a language in the Settings → General dropdown by its own name. */
export async function pickLanguage(page: Page, dialog: Locator, name: string): Promise<void> {
  await dialog.getByRole("combobox", { name: /^(Language|Dil|Idioma|语言|Idioma|Langue|Sprache|言語|언어|Язык)$/ }).click();
  await page.getByRole("option", { name, exact: true }).click();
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

/** Adds a preset model through Settings → Models, then closes Settings. The key is a fake one. */
export async function addModel(page: Page, provider: string, model: string): Promise<void> {
  await page.goto("/#settings/models");
  const dialog = await settingsOpen(page);
  const first = dialog.getByRole("button", { name: "Add your first model" });
  await (((await first.count()) > 0 ? first : dialog.getByRole("button", { name: "Add model" }).first())).click();
  await dialog.getByRole("button", { name: new RegExp(`^${provider}`) }).click();
  const key = dialog.getByLabel("API key", { exact: true });
  if ((await key.count()) > 0) await key.fill(FAKE_KEY);
  await dialog.getByLabel("Model", { exact: true }).fill(model);
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog.locator("li.model-row").filter({ hasText: model })).toHaveCount(1);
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
