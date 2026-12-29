import { readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type APIRequestContext } from '@playwright/test';

const local = !process.env.SITE_URL;
const hashedFiles = fileURLToPath(new URL('../../dist/_astro/', import.meta.url));
const year = 365 * 24 * 60 * 60;

/** The time in seconds that a browser may keep the file at `path`. */
async function maxAge(request: APIRequestContext, path: string) {
  const response = await request.get(path);
  expect(response.status(), path).toBe(200);
  return Number(/max-age=(\d+)/.exec(response.headers()['cache-control'] ?? '')?.[1]);
}

for (const [acceptLanguage, target] of [
  ['fr-CH,it;q=0.8', '/fr/'],
  ['it;q=0.5,fr;q=0.9', '/fr/'],
  ['de,it;q=0.5', '/it/'],
  ['en-US,en;q=0.9,it;q=0.8', '/en/'],
  ['it,fr', '/it/'],
  ['de', '/en/'],
  [undefined, '/en/'],
  // As a browser writes it, with spaces and a wildcard.
  ['de-CH, de;q=0.9, it-CH;q=0.8, fr;q=0.7, *;q=0.5', '/it/'],
  ['IT-ch', '/it/'],
  // q=0 means "not this one".
  ['de,fr;q=0', '/en/'],
  // Francoprovençal, spoken in the valley, is not a form of French.
  ['frp,it;q=0.9', '/it/'],
] as const) {
  test(`/ with the languages ${acceptLanguage ?? '(none)'} leads to ${target}`, async ({ request }) => {
    const response = await request.get('/', {
      headers: acceptLanguage ? { 'Accept-Language': acceptLanguage } : {},
      maxRedirects: 0,
    });

    expect(response.status()).toBe(302);
    expect(new URL(response.headers()['location']!, response.url()).pathname).toBe(target);
    expect(response.headers()['cache-control']).toBe('no-store');
  });
}

test('an address with a language stays, whatever the browser asks for', async ({ request }) => {
  const response = await request.get('/fr/', {
    headers: { 'Accept-Language': 'it' },
    maxRedirects: 0,
  });

  expect(response.status()).toBe(200);
  expect(await response.text()).toContain('<html lang="fr"');
});

for (const language of ['it', 'fr', 'en']) {
  test(`an unknown address under /${language}/ gets the 404 page in that language`, async ({ page }) => {
    const response = await page.goto(`/${language}/xyz/`);

    expect(response?.status()).toBe(404);
    expect(new URL(page.url()).pathname).toBe(`/${language}/xyz/`);
    await expect(page.locator('html')).toHaveAttribute('lang', language);
  });
}

for (const [acceptLanguage, language] of [
  ['fr-CH,it;q=0.8', 'fr'],
  ['fr;q=0.5,it;q=0.9', 'it'],
  ['de', 'en'],
  [undefined, 'en'],
] as const) {
  test(`/xyz/ with the languages ${acceptLanguage ?? '(none)'} gets the 404 page in ${language}`, async ({ request }) => {
    const response = await request.get('/xyz/', {
      headers: {
        // As a browser sends it when it opens a page: Cloudflare may treat such a request differently.
        'Sec-Fetch-Mode': 'navigate',
        ...(acceptLanguage && { 'Accept-Language': acceptLanguage }),
      },
      maxRedirects: 0,
    });

    expect(response.status()).toBe(404);
    expect(response.headers()['content-type']).toContain('text/html');
    const notFoundPage = await request.get(`/${language}/404.html`);
    expect(notFoundPage.status()).toBe(200);
    expect(await response.text()).toBe(await notFoundPage.text());
  });
}

test('a missing file with a hash in its name is a 404 that is not kept', async ({ request }) => {
  const response = await request.get('/_astro/old.12345678.js', { maxRedirects: 0 });

  expect(response.status()).toBe(404);
  expect(response.headers()['cache-control'] ?? '').not.toMatch(/max-age=[1-9]/);
});

test('files with a hash in their name are kept for a year, pages are not', async ({ request }) => {
  test.skip(!local, 'reads the files of the local build');

  const files = readdirSync(hashedFiles, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(hashedFiles, join(entry.parentPath, entry.name)).replaceAll(sep, '/'));
  expect(files).not.toHaveLength(0);
  for (const file of files) {
    expect(await maxAge(request, `/_astro/${file}`), file).toBeGreaterThanOrEqual(year);
  }
  expect(await maxAge(request, '/fr/noms-et-origines/')).toBe(0);
});

for (const language of ['it', 'fr', 'en']) {
  // The other pages come back well, and faster, from the browser's cache.
  test(`only the home page of /${language}/ is loaded again on return`, async ({ request }) => {
    const cacheControl = async (path: string) => (await request.get(path)).headers()['cache-control'];

    expect(await cacheControl(`/${language}/`)).toBe('no-store');
    for (const path of ['noms-et-origines/', 'credits/', 'xyz/']) {
      expect(await cacheControl(`/${language}/${path}`), path).not.toContain('no-store');
    }
  });
}

test('search engines are told to skip the test addresses only', async ({ request }) => {
  test.skip(!local, 'only the local runtime takes any host name');

  const robots = async (host: string) => {
    const response = await request.get('/fr/', { headers: { Host: host } });
    expect(response.status(), host).toBe(200);
    return response.headers()['x-robots-tag'];
  };

  expect(await robots('histoire.example.workers.dev')).toBe('noindex');
  // The address of one uploaded version.
  expect(await robots('1a2b3c4d-histoire.example.workers.dev')).toBe('noindex');
  expect(await robots('histoire.vda.it')).toBeUndefined();
});
