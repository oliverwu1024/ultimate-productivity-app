import { defineConfig, devices } from '@playwright/test'

// Test data is built with local-time Date math in the runner process, and
// the browser runs in `timezoneId` below — they must agree, whatever zone
// the machine (or CI runner) is in. Workers inherit this env.
const TZ = 'Australia/Melbourne'
process.env.TZ = TZ

// Tests a production build (bundled, as shipped) served by `vite preview`,
// built with API base '/api' so page.route mocks intercept every call and the
// suite never touches a real backend. The dev server was flaky here: it
// compiles each lazy page on first request, and parallel workers raced it.
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  // Headroom on big local machines: one preview server feeds every browser.
  workers: process.env.CI ? undefined : 6,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: 'http://localhost:5179',
    timezoneId: TZ,
    locale: 'en-AU',
    trace: 'retain-on-failure',
    // Locally you can point at an installed Chrome: PW_CHROME=/usr/bin/google-chrome
    launchOptions: process.env.PW_CHROME ? { executablePath: process.env.PW_CHROME } : {},
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 1000 } } }],
  webServer: {
    // Own outDir so it never clobbers a real `npm run build` in dist/.
    command:
      'VITE_API_BASE_URL=/api npx vite build --outDir dist-e2e --emptyOutDir --logLevel warn && npx vite preview --outDir dist-e2e --port 5179 --strictPort',
    url: 'http://localhost:5179',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
})
