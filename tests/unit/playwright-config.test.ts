import { execFileSync } from 'node:child_process';
import { afterEach, expect, test, vi } from 'vitest';

afterEach(() => vi.unstubAllEnvs());

async function configWith(siteUrl: string | undefined, swap?: string) {
  vi.stubEnv('SITE_URL', siteUrl);
  vi.stubEnv('SWAP_BROWSERS', swap);
  vi.resetModules();
  return (await import('../../playwright.config')).default;
}

test.each([
  ['Chromium', 'WebKit', undefined],
  ['WebKit', 'Chromium', '1'],
])('desktop tests run in %s and phone tests in %s when SWAP_BROWSERS is %j', async (desktop, phone, swap) => {
  const { projects } = await configWith(undefined, swap);

  expect(projects).toMatchObject([
    { grepInvert: /@phone/, use: { browserName: desktop.toLowerCase(), viewport: { width: 1440, height: 900 } } },
    { grep: /@phone/, use: { browserName: phone.toLowerCase(), viewport: { width: 390, height: 844 } } },
  ]);
});

// More tests make every change wait longer, so a new one takes the place of one that matters less.
test.each([
  ['component', 100],
  ['e2e', 30],
])('"npm run test:%s" runs at most %i tests', { timeout: 60_000 }, (suite, most) => {
  const list = execFileSync('npm', ['run', `test:${suite}`, '--', '--list'], { encoding: 'utf8' });

  expect(Number(/^Total: (\d+) tests/m.exec(list)?.[1])).toBeLessThanOrEqual(most);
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
