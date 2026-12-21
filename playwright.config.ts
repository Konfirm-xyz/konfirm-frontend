import { defineConfig, devices } from "@playwright/test";

/**
 * Playwright configuration for end-to-end browser tests.
 *
 * Specs live under `e2e/` and use Playwright's default `.spec.ts` naming.
 * `testDir: ./e2e` alone keeps Playwright away from the vitest unit tests
 * under `src/`, which cannot run under the Playwright runner.
 */
export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.spec.ts",
 * Browser specs live under e2e/. Vitest runs the unit tests under src/.
 */
export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.{e2e,spec}.ts",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: "list",
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000",
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: "npm run dev",
    url: "http://localhost:3000",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
