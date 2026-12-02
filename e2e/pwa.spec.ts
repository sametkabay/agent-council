import fs from "node:fs";
import path from "node:path";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { FAKE_KEY, mockProvider } from "./helpers.ts";
import { pressReplay } from "./session.ts";

test.use({ serviceWorkers: "allow" });

const SW_PATH = path.resolve("dist/sw.js");

type VisitMode = "first-visit" | "with-controller";

/** Wait until a worker controls this document without reloading (first-visit path). */
async function waitForControllerNoReload(page: Page): Promise<void> {
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller), { timeout: 30_000 });
}

/**
 * Ensures a controlling worker. May reload a few times — use only for the
 * "opened under an existing controller" half of the state table.
 */
async function waitForControllingWorker(page: Page): Promise<void> {
  await page.waitForFunction(async () => {
    if (!("serviceWorker" in navigator)) return false;
    const reg = await navigator.serviceWorker.getRegistration();
    return Boolean(reg?.active);
  }, { timeout: 30_000 });
  for (let attempt = 0; attempt < 3; attempt++) {
    if (await page.evaluate(() => Boolean(navigator.serviceWorker.controller))) return;
    await page.reload({ waitUntil: "domcontentloaded" });
  }
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller), { timeout: 15_000 });
}

async function openVisit(page: Page, mode: VisitMode): Promise<void> {
  await page.goto("/");
  if (mode === "first-visit") await waitForControllerNoReload(page);
  else await waitForControllingWorker(page);
}

/** Snapshot `dist/sw.js` so a later restore undoes test bumps. */
function captureServiceWorker(): () => void {
  const original = fs.readFileSync(SW_PATH, "utf8");
  return () => fs.writeFileSync(SW_PATH, original);
}

async function askForUpdate(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    await reg?.update();
  });
}

/** Append bytes on disk, then poll `update()` until a waiting worker (or the banner) appears. */
async function triggerUpdatePrompt(page: Page): Promise<void> {
  fs.appendFileSync(SW_PATH, `\n// e2e-bump ${Date.now()}\n`);
  await expect
    .poll(async () => {
      await askForUpdate(page);
      const state = await page.evaluate(async () => {
        const reg = await navigator.serviceWorker.getRegistration();
        return {
          waiting: Boolean(reg?.waiting),
          banner: Boolean(document.querySelector('[data-testid="pwa-update-banner"]')),
        };
      });
      return state.waiting || state.banner;
    }, { timeout: 30_000, intervals: [200, 400, 800, 1_200] })
    .toBe(true);
}

async function expectUpdateBanner(page: Page): Promise<void> {
  await expect(page.getByTestId("pwa-update-banner")).toBeVisible({ timeout: 30_000 });
}

/** Abort cross-origin noise so a second tab stays focused on the preview origin. */
async function blockForeignOrigins(page: Page, origin: string): Promise<void> {
  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (url.startsWith(origin) || url.startsWith("data:") || url.startsWith("blob:")) {
      return route.continue();
    }
    return route.abort();
  });
}

test.describe("PWA", () => {
  test("exposes a relative manifest and icons", async ({ page, request }) => {
    await page.goto("/");
    const href = await page.locator('link[rel="manifest"]').getAttribute("href");
    expect(href).toBeTruthy();
    const manifestUrl = new URL(href!, page.url());
    const res = await request.get(manifestUrl.toString());
    expect(res.ok()).toBe(true);
    const manifest = (await res.json()) as {
      start_url: string;
      scope: string;
      display: string;
      icons: Array<{ src: string; sizes: string; purpose?: string }>;
    };
    expect(manifest.start_url).toBe("./");
    expect(manifest.scope).toBe("./");
    expect(manifest.display).toBe("standalone");
    expect(manifest.icons.some((icon) => icon.sizes === "192x192")).toBe(true);
    expect(manifest.icons.some((icon) => icon.sizes === "512x512")).toBe(true);
    expect(manifest.icons.some((icon) => icon.purpose === "maskable")).toBe(true);
    for (const icon of manifest.icons) {
      const iconUrl = new URL(icon.src, manifestUrl);
      expect((await request.get(iconUrl.toString())).ok(), icon.src).toBe(true);
    }
    await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute("href", /apple-touch-icon\.png/);
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", /#/);
  });

  test("opens the shell offline after the worker activates", async ({ page, context }) => {
    await page.goto("/");
    await waitForControllingWorker(page);

    await context.setOffline(true);
    const cached = await page.evaluate(async () => {
      const res = await fetch("./");
      return { ok: res.ok, status: res.status, type: res.headers.get("content-type") ?? "" };
    });
    expect(cached.ok).toBe(true);
    expect(cached.status).toBe(200);
    expect(cached.type).toMatch(/html/i);

    await page.goto(page.url(), { waitUntil: "domcontentloaded" });
    await expect(page.locator(".app")).toBeVisible();
    await expect(page.getByTestId("offline-banner")).toBeVisible();
    await context.setOffline(false);
  });

  test("never puts a provider request or API key into Cache Storage", async ({ page }) => {
    const providerUrl = "https://api.openai.com/v1/chat/completions";
    await mockProvider(page, providerUrl, () => ({
      status: 200,
      json: {
        id: "chatcmpl-pwa",
        choices: [{ message: { role: "assistant", content: "pong" }, finish_reason: "stop" }],
        usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
      },
    }));

    await page.goto("/");
    await waitForControllingWorker(page);

    await page.evaluate(async ({ url, key }) => {
      sessionStorage.setItem("agent-council:key:openai", key);
      await fetch(url, {
        method: "POST",
        headers: {
          authorization: `Bearer ${key}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model: "gpt-test",
          messages: [{ role: "user", content: "hi" }],
        }),
      });
    }, { url: providerUrl, key: FAKE_KEY });

    const leak = await page.evaluate(async ({ key, provider }) => {
      const names = await caches.keys();
      const blobs: string[] = [];
      const urls: string[] = [];
      for (const name of names) {
        const cache = await caches.open(name);
        for (const req of await cache.keys()) {
          urls.push(req.url);
          const res = await cache.match(req);
          if (res) blobs.push(await res.text());
        }
      }
      const haystack = `${names.join("\n")}\n${urls.join("\n")}\n${blobs.join("\n")}`;
      return {
        names,
        urls,
        hasKey: haystack.includes(key),
        hasProvider: urls.some((u) => u.includes("api.openai.com")) || haystack.includes(provider),
      };
    }, { key: FAKE_KEY, provider: providerUrl });

    expect(leak.hasKey, `cache held key; caches=${leak.names.join(",")}`).toBe(false);
    expect(leak.hasProvider, `cache held provider traffic; urls=${leak.urls.join(",")}`).toBe(false);
  });

  test("does not expose a production QA hook for the update prompt", async ({ page }) => {
    await page.goto("/");
    expect(await page.evaluate(() => typeof (window as Window & { __acPwaShowUpdate?: unknown }).__acPwaShowUpdate)).toBe(
      "undefined",
    );
  });

  /**
   * State table (visit mode × how Reload is used):
   *   first-visit | with-controller
   *     × this-tab Reload
   *     × other-tab Reload → prompt returns → later Reload
   * Install never auto-reloads; only the tab that asks refreshes.
   */
  for (const mode of ["first-visit", "with-controller"] as const) {
    test(`${mode}: Reload on this tab refreshes the page`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== "chromium", "service worker update is a Chromium check");
      test.setTimeout(90_000);
      let restore: (() => void) | null = null;
      try {
        await openVisit(page, mode);
        await page.evaluate(() => {
          (window as Window & { __acPwaMark?: number }).__acPwaMark = 1;
        });
        restore = captureServiceWorker();
        await triggerUpdatePrompt(page);
        await expectUpdateBanner(page);

        const reloaded = page.waitForEvent("load");
        await page.getByRole("button", { name: "Reload" }).click();
        await reloaded;
        await expect(page.locator(".app")).toBeVisible({ timeout: 30_000 });
        expect(await page.evaluate(() => (window as Window & { __acPwaMark?: number }).__acPwaMark)).toBeUndefined();
      } finally {
        restore?.();
      }
    });

    test(`${mode}: other-tab Reload leaves this tab; later Reload works`, async ({ page, context, baseURL }, testInfo) => {
      test.skip(testInfo.project.name !== "chromium", "two-tab service worker update is a Chromium check");
      test.setTimeout(120_000);
      let restore: (() => void) | null = null;
      try {
        const pageA = page;
        await openVisit(pageA, mode);

        const origin = baseURL ?? "http://localhost:4183";
        const pageB = await context.newPage();
        await blockForeignOrigins(pageB, origin);
        await openVisit(pageB, mode);

        await pageA.evaluate(() => {
          (window as Window & { __acPwaTab?: string }).__acPwaTab = "A";
        });

        restore = captureServiceWorker();
        await triggerUpdatePrompt(pageA);
        await askForUpdate(pageB);
        await expectUpdateBanner(pageA);
        await expectUpdateBanner(pageB);

        await pageA.getByRole("button", { name: "Later" }).click();
        await expect(pageA.getByTestId("pwa-update-banner")).toHaveCount(0);

        let aNavigated = false;
        pageA.on("framenavigated", (frame) => {
          if (frame === pageA.mainFrame()) aNavigated = true;
        });

        const bReloaded = pageB.waitForEvent("load");
        await pageB.getByRole("button", { name: "Reload" }).click();
        await bReloaded;
        await expect(pageB.locator(".app")).toBeVisible({ timeout: 30_000 });

        expect(aNavigated).toBe(false);
        expect(await pageA.evaluate(() => (window as Window & { __acPwaTab?: string }).__acPwaTab)).toBe("A");

        // Prompt returns after the other tab activated the worker (controllerchange).
        await expect
          .poll(async () => pageA.getByTestId("pwa-update-banner").count(), {
            timeout: 30_000,
            intervals: [200, 400, 800, 1_200],
          })
          .toBe(1);
        await expectUpdateBanner(pageA);

        const aReloaded = pageA.waitForEvent("load");
        await pageA.getByRole("button", { name: "Reload" }).click();
        await aReloaded;
        await expect(pageA.locator(".app")).toBeVisible();
        expect(await pageA.evaluate(() => (window as Window & { __acPwaTab?: string }).__acPwaTab)).toBeUndefined();
      } finally {
        restore?.();
      }
    });
  }

  test("offline + update overlays keep the replay hall in view at 1440×900", async ({ page, context }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    let restore: (() => void) | null = null;
    try {
      await page.goto("/");
      await waitForControllingWorker(page);

      await page.getByRole("button", { name: "History", exact: true }).click();
      await page.locator("dialog.hd[open]").getByRole("button", { name: /Sample record/ }).click();
      await expect(page.locator(".rv")).toBeVisible();
      await pressReplay(page, "To end");
      await expect(page.locator(".app")).toHaveAttribute("data-screen", "replay");

      restore = captureServiceWorker();
      await triggerUpdatePrompt(page);
      await expectUpdateBanner(page);
      await context.setOffline(true);
      await expect(page.getByTestId("offline-banner")).toBeVisible();

      const notices = page.getByTestId("pwa-notices");
      await expect(notices).toHaveClass(/pwa-notices--overlay/);

      const metrics = await page.evaluate(() => {
        const doc = document.documentElement;
        const seats = Array.from(document.querySelectorAll<HTMLElement>(".cs-seat")).map((seat) => {
          const r = seat.getBoundingClientRect();
          return { top: r.top, bottom: r.bottom, height: r.height };
        });
        const main = document.querySelector(".rv-main");
        const mainBox = main?.getBoundingClientRect();
        return {
          scrollHeight: doc.scrollHeight,
          innerHeight: window.innerHeight,
          seats,
          mainHeight: mainBox?.height ?? 0,
          mainBottom: mainBox?.bottom ?? 0,
        };
      });

      expect(metrics.scrollHeight).toBeLessThanOrEqual(metrics.innerHeight);
      expect(metrics.seats.length).toBeGreaterThanOrEqual(3);
      for (const seat of metrics.seats) {
        expect(seat.height).toBeGreaterThan(20);
        expect(seat.top).toBeGreaterThanOrEqual(-1);
        expect(seat.bottom).toBeLessThanOrEqual(metrics.innerHeight + 1);
      }
      expect(metrics.mainBottom).toBeLessThanOrEqual(metrics.innerHeight + 1);

      // Notices float clear of the transport (bottom-right toast vs left-column bar).
      const toolbar = page.locator(".rp-toolbar");
      if (await toolbar.isVisible()) {
        const noticeBox = await notices.boundingBox();
        const toolBox = await toolbar.boundingBox();
        expect(noticeBox).not.toBeNull();
        expect(toolBox).not.toBeNull();
        if (noticeBox && toolBox) {
          const overlapX =
            Math.min(noticeBox.x + noticeBox.width, toolBox.x + toolBox.width) - Math.max(noticeBox.x, toolBox.x);
          const overlapY =
            Math.min(noticeBox.y + noticeBox.height, toolBox.y + toolBox.height) - Math.max(noticeBox.y, toolBox.y);
          expect(overlapX > 0 && overlapY > 0).toBe(false);
        }
      }
    } finally {
      await context.setOffline(false);
      restore?.();
    }
  });

  test("offline + update overlays keep seats in view on a phone", async ({ page, context }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 390, height: 844 });
    let restore: (() => void) | null = null;
    try {
      await page.goto("/");
      await waitForControllingWorker(page);

      await page.getByRole("button", { name: "History", exact: true }).click();
      await page.locator("dialog.hd[open]").getByRole("button", { name: /Sample record/ }).click();
      await expect(page.locator(".rv")).toBeVisible();

      restore = captureServiceWorker();
      await triggerUpdatePrompt(page);
      await expectUpdateBanner(page);
      await context.setOffline(true);
      await expect(page.getByTestId("offline-banner")).toBeVisible();
      await expect(page.getByTestId("pwa-notices")).toHaveClass(/pwa-notices--overlay/);

      const seats = await page.locator(".cs-seat").evaluateAll((nodes) =>
        nodes.map((node) => {
          const r = (node as HTMLElement).getBoundingClientRect();
          return { top: r.top, bottom: r.bottom, height: r.height };
        }),
      );
      expect(seats.length).toBeGreaterThanOrEqual(1);
      // At least one seat card is on screen (phone may scroll the hall).
      expect(seats.some((s) => s.height > 20 && s.top < 844 && s.bottom > 0)).toBe(true);
    } finally {
      await context.setOffline(false);
      restore?.();
    }
  });
});

test.describe("PWA chunk load (no service worker)", () => {
  // Precache would hide a 404; this checks the ErrorBoundary path alone.
  test.use({ serviceWorkers: "block" });

  test("a missing ReplayView chunk shows the reload boundary, not a blank root", async ({ page }) => {
    test.setTimeout(60_000);
    await page.goto("/");
    await page.route("**/assets/ReplayView-*.js", (route) => route.fulfill({ status: 404, body: "gone" }));

    await page.getByRole("button", { name: "History", exact: true }).click();
    await page.locator("dialog.hd[open]").getByRole("button", { name: /Sample record/ }).click();

    const boundary = page.getByTestId("chunk-load-error");
    await expect(boundary).toBeVisible({ timeout: 15_000 });
    await expect(boundary.getByRole("button", { name: /Reload|Yeniden yükle/ })).toBeVisible();
    // Preload failure also surfaces the update prompt; notices stay mounted with the shell.
    await expect(page.getByTestId("pwa-update-banner")).toBeVisible();
    await expect(page.locator(".app")).toBeVisible();
    const rootLen = await page.evaluate(() => document.getElementById("root")?.innerHTML.length ?? 0);
    expect(rootLen).toBeGreaterThan(100);
  });
});
