import { readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type APIRequestContext } from '@playwright/test';
import fr from '../../src/texts/fr.json' with { type: 'json' };

const local = !process.env.SITE_URL;
const hashedFiles = fileURLToPath(new URL('../../dist/_astro/', import.meta.url));
const year = 365 * 24 * 60 * 60;

/** The time in seconds that a browser may keep the file at `path`. */
async function maxAge(request: APIRequestContext, path: string) {
  const response = await request.get(path);
  expect(response.status(), path).toBe(200);
  return Number(/max-age=(\d+)/.exec(response.headers()['cache-control'] ?? '')?.[1]);
}

test('/ leads to the language that the browser prefers, and an address with a language stays', async ({ request }) => {
  const response = await request.get('/', { headers: { 'Accept-Language': 'fr-CH,it;q=0.8' }, maxRedirects: 0 });

  expect(response.status()).toBe(302);
  expect(new URL(response.headers()['location']!, response.url()).pathname).toBe('/fr/');
  expect(response.headers()['cache-control']).toBe('no-store');

  for (const [path, status] of [['/fr/', 200], ['/fr/xyz/', 404]] as const) {
    const stays = await request.get(path, { headers: { 'Accept-Language': 'it' }, maxRedirects: 0 });
    expect(stays.status(), path).toBe(status);
    expect(await stays.text(), path).toContain('<html lang="fr"');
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
  const text = await response.text();
  expect(text).toContain('<html lang="fr"');
  expect(text).toContain(fr.notFound.text);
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
