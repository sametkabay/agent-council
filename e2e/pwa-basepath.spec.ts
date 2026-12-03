import { expect, test } from "./fixtures.ts";

test.use({ serviceWorkers: "allow" });

test.describe("PWA under /agent-council/", () => {
  test("registers the worker and resolves icons under the Pages base", async ({ page, request }) => {
    test.setTimeout(90_000);
    await page.goto("./");
    await expect(page.locator('link[rel="manifest"]')).toBeAttached();

    const href = await page.locator('link[rel="manifest"]').getAttribute("href");
    expect(href).toBeTruthy();
    const manifestUrl = new URL(href!, page.url());
    expect(manifestUrl.pathname.startsWith("/agent-council/")).toBe(true);

    const res = await request.get(manifestUrl.toString());
    expect(res.ok(), `manifest ${manifestUrl} → ${res.status()}`).toBe(true);
    expect(res.headers()["content-type"] ?? "").toMatch(/json|webmanifest/i);
    const manifest = (await res.json()) as {
      start_url: string;
      scope: string;
      icons: Array<{ src: string }>;
    };
    expect(manifest.start_url).toBe("./");
    expect(manifest.scope).toBe("./");

    for (const icon of manifest.icons) {
      const iconUrl = new URL(icon.src, manifestUrl);
      expect(iconUrl.pathname.startsWith("/agent-council/")).toBe(true);
      expect((await request.get(iconUrl.toString())).ok(), icon.src).toBe(true);
    }

    await page.waitForFunction(async () => {
      if (!("serviceWorker" in navigator)) return false;
      const reg = await navigator.serviceWorker.getRegistration();
      return Boolean(reg?.active);
    }, { timeout: 30_000 });
    for (let attempt = 0; attempt < 3; attempt++) {
      if (await page.evaluate(() => Boolean(navigator.serviceWorker.controller))) break;
      await page.reload({ waitUntil: "domcontentloaded" });
    }
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller), { timeout: 30_000 });

    const scope = await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.getRegistration();
      return reg?.scope ?? null;
    });
    expect(scope).toMatch(/\/agent-council\/$/);
  });
});
