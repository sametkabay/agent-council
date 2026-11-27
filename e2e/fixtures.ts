import { expect, test as base } from "@playwright/test";

/**
 * Every test is offline: a request that leaves the preview server is aborted and, at the end of
 * the test, reported. No fonts, icons or scripts come from a CDN, and no test calls a provider.
 */
export const test = base.extend<{ noNetwork: boolean }>({
  noNetwork: [
    async ({ page, baseURL }, use) => {
      const external: string[] = [];
      await page.route("**/*", (route) => {
        const url = route.request().url();
        if (url.startsWith(baseURL ?? "http://localhost") || url.startsWith("data:") || url.startsWith("blob:")) return route.continue();
        external.push(url);
        return route.abort();
      });
      await use(true);
      expect(external, "requests that left the app").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

export const PREFS_KEY = "agent-council:prefs";
