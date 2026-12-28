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
      // Without --ignore-lock, Astro moves the server to the background when a
      // coding agent runs it, and Playwright then sees the command end.
      command: 'npm run build && npm run preview -- --ignore-lock',
      // Astro takes another port when 4321 is busy, so the port is read from its output.
      wait: { stdout: /localhost:(?<SITE_PORT>\d+)/ },
    },
  }),
});
