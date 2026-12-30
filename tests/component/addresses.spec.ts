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

test.skip(({ browserName, viewport }) => browserName !== 'chromium' || viewport!.width < 500, 'no browser takes part');

test('/ leads to the language that the browser prefers', async ({ request }) => {
  const response = await request.get('/', { headers: { 'Accept-Language': 'fr-CH,it;q=0.8' }, maxRedirects: 0 });

  expect(response.status()).toBe(302);
  expect(new URL(response.headers()['location']!, response.url()).pathname).toBe('/fr/');
  expect(response.headers()['cache-control']).toBe('no-store');
});

test('an address with a language stays, whatever the browser asks for', async ({ request }) => {
  for (const [path, status] of [['/fr/', 200], ['/fr/xyz/', 404]] as const) {
    const response = await request.get(path, { headers: { 'Accept-Language': 'it' }, maxRedirects: 0 });

    expect(response.status(), path).toBe(status);
    expect(await response.text(), path).toContain('<html lang="fr"');
  }
});

test('/xyz/ gets the 404 page in the language that the browser prefers', async ({ request }) => {
  const response = await request.get('/xyz/', {
    // The second as a browser sends it when it opens a page: Cloudflare may treat such a request differently.
    headers: { 'Accept-Language': 'fr-CH,it;q=0.8', 'Sec-Fetch-Mode': 'navigate' },
    maxRedirects: 0,
  });

  expect(response.status()).toBe(404);
  expect(response.headers()['content-type']).toContain('text/html');
  expect(await response.text()).toContain('<html lang="fr"');
});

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

// The other pages come back well, and faster, from the browser's cache.
test('only the home page is loaded again on return', async ({ request }) => {
  const cacheControl = async (path: string) => (await request.get(path)).headers()['cache-control'];

  for (const language of ['it', 'fr', 'en']) expect(await cacheControl(`/${language}/`), language).toBe('no-store');
  for (const path of ['noms-et-origines/', 'credits/', 'xyz/']) {
    expect(await cacheControl(`/fr/${path}`), path).not.toContain('no-store');
  }
});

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
