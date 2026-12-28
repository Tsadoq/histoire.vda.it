import { defineConfig } from '@playwright/test';

const browsers = ['chromium', 'webkit'] as const;
const screens = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
];

const siteUrl = process.env.SITE_URL;

export default defineConfig({
  testDir: 'tests',
  testMatch: '**/*.spec.ts',
  fullyParallel: true,
  use: {
    // SITE_PORT is set below, once the local server says which port it got.
    baseURL: siteUrl || `http://localhost:${process.env.SITE_PORT}`,
  },
  projects: browsers.flatMap((browserName) =>
    screens.map((viewport) => ({
      name: `${browserName}-${viewport.width}x${viewport.height}`,
      use: { browserName, viewport },
    })),
  ),
  ...(!siteUrl && {
    webServer: {
      // Port 0 takes a free port, so that two runs on one machine never want the same.
      command: 'npm run build && npx wrangler dev --port 0 --inspector-port 0',
      wait: { stdout: /Ready on http:\/\/localhost:(?<SITE_PORT>\d+)/ },
    },
  }),
});
