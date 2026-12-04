import { expect, test as base } from "@playwright/test";

/**
 * Every test is offline: a request that leaves the preview server is aborted and, at the end of
 * the test, reported. No fonts, icons or scripts come from a CDN, and no test calls a provider.
 */
export const test = base.extend<{ noNetwork: boolean }>({
  noNetwork: [
    async ({ page, baseURL }, use) => {
      // Production build talks to Zibby `/api/ai`; e2e enables the kit mock before the app boots.
      await page.addInitScript(() => {
        (window as unknown as { __zibbyAiMock: boolean }).__zibbyAiMock = true;
      });
      const external: string[] = [];
      await page.route("**/*", (route) => {
        const url = route.request().url();
        // The top bar asks GitHub for the star count; answer it here so no test depends on the network.
        if (url === "https://api.github.com/repos/sametkabay/agent-council") {
          return route.fulfill({ json: { stargazers_count: 1234 }, headers: { "access-control-allow-origin": "*" } });
        }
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
