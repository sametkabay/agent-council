import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests run against the production build, served by `vite preview`. They are not part
 * of the pre-commit hook (`npm run e2e` by hand, and before a review request).
 * No test reaches the network: `e2e/fixtures.ts` aborts every request that leaves the preview.
 */
const PORT = 4183;

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
  },
  webServer: {
    command: `npm run build && npm run preview -- --port ${PORT} --strictPort --bypass-lock`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 180_000,
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
    // Pixel 7 is 412 px wide; the 360 px width is set inside the tests that need it.
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
});
