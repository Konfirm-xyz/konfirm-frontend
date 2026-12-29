import { defineConfig, devices } from "@playwright/test";

/**
 * Playwright configuration for end-to-end browser tests.
 *
 * Specs live under `e2e/` and use Playwright's default `.spec.ts` naming.
 * `testDir: ./e2e` alone keeps Playwright away from the vitest unit tests
 * under `src/`, which cannot run under the Playwright runner.
 *
 * Projects:
 * - chromium: desktop; every spec except the phone flow.
 * - iphone-13 (WebKit) and pixel-7 (Chromium): the phone-first launch flow
 *   (`mobile-flow.spec.ts`). The backend is mocked with route interception,
 *   so these need no running API.
 *
 * Server: production build by default (`npm run build` first), on port 3100
 * so it never collides with a dev server. Set PLAYWRIGHT_WEB_COMMAND to
 * override (e.g. "npm run dev -- -p 3100").
 */
const PORT = Number(process.env.PLAYWRIGHT_PORT ?? 3100);
const BASE_URL = process.env.PLAYWRIGHT_BASE_URL ?? `http://localhost:${PORT}`;
// live-testnet.spec.ts is skipped unless E2E_LIVE=1 (launch/e2e/run.sh).
const MOBILE_SPECS = /(mobile-flow|live-testnet)\.spec\.ts/;

export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.{e2e,spec}.ts",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: "list",
  use: {
    baseURL: BASE_URL,
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      testIgnore: MOBILE_SPECS,
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "iphone-13",
      testMatch: MOBILE_SPECS,
      // WebKit by default (real Safari engine). PW_IPHONE_BROWSER=chromium runs
      // the same iPhone viewport/UA/touch profile on Chromium where WebKit
      // can't be installed — that is NOT a Safari test.
      use: {
        ...devices["iPhone 13"],
        ...(process.env.PW_IPHONE_BROWSER === "chromium" ? { browserName: "chromium" as const } : {}),
      },
    },
    {
      name: "pixel-7",
      testMatch: MOBILE_SPECS,
      use: { ...devices["Pixel 7"] },
    },
  ],
  webServer: process.env.PLAYWRIGHT_BASE_URL
    ? undefined
    : {
        command: process.env.PLAYWRIGHT_WEB_COMMAND ?? `npm run start -- -p ${PORT}`,
        url: BASE_URL,
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
      },
});
