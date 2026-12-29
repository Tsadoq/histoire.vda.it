import { afterEach, expect, test, vi } from 'vitest';

afterEach(() => vi.unstubAllEnvs());

async function configWith(siteUrl: string | undefined) {
  vi.stubEnv('SITE_URL', siteUrl);
  vi.resetModules();
  return (await import('../../playwright.config')).default;
}

test('the browser tests run in Chromium and WebKit, on a desktop and a phone screen', async () => {
  const config = await configWith(undefined);

  expect(config.projects?.map((project) => project.use)).toMatchObject([
    { browserName: 'chromium', viewport: { width: 1440, height: 900 } },
    { browserName: 'chromium', viewport: { width: 390, height: 844 } },
    { browserName: 'webkit', viewport: { width: 1440, height: 900 } },
    { browserName: 'webkit', viewport: { width: 390, height: 844 } },
  ]);
});

test('the browser tests use the address in SITE_URL', async () => {
  const config = await configWith('https://example.org');

  expect(config.use?.baseURL).toBe('https://example.org');
  expect(config.webServer).toBeUndefined();
  expect(config.retries).toBeGreaterThan(0);
});

// GitHub Actions gives an empty string for a value that is not set.
test.each([undefined, ''])('the browser tests make a local build when SITE_URL is %j', async (siteUrl) => {
  const config = await configWith(siteUrl);

  expect(config.use?.baseURL).toMatch(/^http:\/\/localhost:/);
  expect(config.webServer).toMatchObject({ command: expect.stringContaining('npm run build') });
  expect(config.retries).toBe(0);
});

// GitHub Actions sets CI to true. On a computer, `test.only` is there to be used.
test.each([
  ['true', true],
  [undefined, false],
])('a forgotten test.only stops the browser tests when CI is %j: %j', async (ci, stops) => {
  vi.stubEnv('CI', ci);

  expect((await configWith(undefined)).forbidOnly).toBe(stops);
});
