import { defineConfig, devices } from '@playwright/test';

// The browser smoke test (smoke/): does the built app render, in a real
// browser, from the real image: the shell, its live updates, each page
// reached and checked by axe, dark and light? Not a suite that walks through
// what the pages do: the packages' own tests cover behaviour, fast and
// without a browser.
//
//   npm run compose -- --profile app up --build --wait   # or any running image
//   npm run smoke                                        # BASE_URL to aim elsewhere
//
// The first time, `npx playwright install chromium` fetches the browser.
export default defineConfig({
  testDir: 'smoke',
  testMatch: '*.smoke.ts',
  forbidOnly: process.env['CI'] !== undefined,
  reporter: process.env['CI'] === undefined ? 'list' : [['github'], ['list']],
  use: {
    baseURL: process.env['BASE_URL'] ?? 'http://localhost:3375',
    // On a failure, test-results/ has a trace to open with
    // `npx playwright show-trace` (CI uploads it).
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
