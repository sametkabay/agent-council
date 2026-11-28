import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests run against the production build, served by `vite preview`. They are not part
 * of the pre-commit hook (`npm run e2e` by hand, and before a review request).
 * No test reaches the network: `e2e/fixtures.ts` aborts every request that leaves the preview.
 */
const PORT = 4183;
// This Mac's WindowServer aborts when Playwright WebKit captures windows.
// Local runs stay on one headless Chromium worker, with no trace filmstrip.
const onMac = process.platform === "darwin";

export default defineConfig({
  testDir: "e2e",
  fullyParallel: !onMac,
  workers: onMac ? 1 : undefined,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: onMac ? "off" : "retain-on-failure",
    video: "off",
    screenshot: "off",
  },
  webServer: {
    command: `npm run build && npm run preview -- --port ${PORT} --strictPort --bypass-lock`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 180_000,
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    // WebKit stays on Linux CI. On this Mac it leaks IOSurfaces and kills WindowServer.
    ...(onMac ? [] : [{ name: "webkit", use: { ...devices["Desktop Safari"] } }]),
    // Pixel 7 is 412 px wide; the 360 px width is set inside the tests that need it.
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
});
