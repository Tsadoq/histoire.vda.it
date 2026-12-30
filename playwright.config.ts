import { defineConfig } from '@playwright/test';

// Each test runs on one screen: on the phone if it has the tag `@phone`. At night the two browsers change places.
const [onDesktop, onPhone] = process.env.SWAP_BROWSERS ? (['webkit', 'chromium'] as const) : (['chromium', 'webkit'] as const);

// Chromium on Linux rounds the width of each letter and colours the edges of text; on a Mac it does neither.
const chromium = { launchOptions: { args: ['--font-render-hinting=none', '--disable-lcd-text'] } };
const browser = (browserName: 'chromium' | 'webkit') => ({ browserName, ...(browserName === 'chromium' && chromium) });

const siteUrl = process.env.SITE_URL;

export default defineConfig({
  testDir: 'tests',
  testMatch: '**/*.spec.ts',
  fullyParallel: true,
  // A forgotten `test.only` would leave out all other tests and still pass.
  forbidOnly: !!process.env.CI,
  // One lost connection to a real address must not fail the whole run.
  retries: siteUrl ? 2 : 0,
  use: {
    // SITE_PORT is set below, once the local server says which port it got.
    baseURL: siteUrl || `http://localhost:${process.env.SITE_PORT}`,
  },
  projects: [
    { name: `desktop-${onDesktop}`, grepInvert: /@phone/, use: { ...browser(onDesktop), viewport: { width: 1440, height: 900 } } },
    { name: `phone-${onPhone}`, grep: /@phone/, use: { ...browser(onPhone), viewport: { width: 390, height: 844 } } },
  ],
  ...(!siteUrl && {
    webServer: {
      // Port 0 takes a free port, so that two runs on one machine never want the same.
      // Without the origin option, a domain in wrangler.jsonc replaces the host name of every request.
      command: 'npm run build && npx wrangler dev --infer-origin-from-routes=false --port 0 --inspector-port 0',
      wait: { stdout: /Ready on http:\/\/localhost:(?<SITE_PORT>\d+)/ },
    },
  }),
});
