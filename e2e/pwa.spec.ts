import { expect, test } from "./fixtures.ts";
import { FAKE_KEY, mockProvider } from "./helpers.ts";

test.use({ serviceWorkers: "allow" });

async function waitForControllingWorker(page: import("@playwright/test").Page): Promise<void> {
  await page.waitForFunction(async () => {
    if (!("serviceWorker" in navigator)) return false;
    const reg = await navigator.serviceWorker.getRegistration();
    return Boolean(reg?.active);
  }, { timeout: 30_000 });
  if (!(await page.evaluate(() => Boolean(navigator.serviceWorker.controller)))) {
    await page.reload({ waitUntil: "domcontentloaded" });
  }
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller), { timeout: 30_000 });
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
});
