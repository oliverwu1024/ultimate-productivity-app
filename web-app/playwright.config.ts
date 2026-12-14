import { defineConfig, devices } from '@playwright/test'

// Runs the Vite dev server (API base '/api') and intercepts every /api call
// with page.route mocks, so the suite never touches a real backend.
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: 'http://localhost:5179',
    timezoneId: 'Australia/Melbourne',
    locale: 'en-AU',
    trace: 'retain-on-failure',
    // Locally you can point at an installed Chrome: PW_CHROME=/usr/bin/google-chrome
    launchOptions: process.env.PW_CHROME ? { executablePath: process.env.PW_CHROME } : {},
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 1000 } } }],
  webServer: {
    // --bypass-lock: allow running alongside a developer's own `npm run dev`.
    command: 'npx vite --port 5179 --strictPort --bypass-lock',
    url: 'http://localhost:5179',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
})
