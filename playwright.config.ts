import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests run against the production build, served by `vite preview`.
 * No test reaches the network: `e2e/fixtures.ts` aborts every request that leaves the preview.
 * On macOS, WebKit is disabled and the suite stays on one headless Chromium worker.
 */
const PORT = 4183;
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
    serviceWorkers: "block",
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
    ...(onMac ? [] : [{ name: "webkit", use: { ...devices["Desktop Safari"] } }]),
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
});
