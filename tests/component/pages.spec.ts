import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { paths } from '../pages';

const languages = ['it', 'fr', 'en'];

/** The mail address, also with an `@` in the writing of HTML or of a URL, and the start of its link. */
const plainMail = /mailto|mail(@|%40|&(#0*64|#x0*40|commat);)|(@|%40|&(#0*64|#x0*40|commat);)histoire\.vda\.it/gi;

const dist = fileURLToPath(new URL('../../dist/', import.meta.url));

test.skip(({ browserName, viewport }) => browserName !== 'chromium' || viewport!.width < 500, 'the same for every browser');

test('each page exists in each language', () => {
  test.skip(!!process.env.SITE_URL, 'reads the files of the local build');

  const built = readdirSync(dist, { recursive: true, encoding: 'utf8' });

  // The whole list is compared, so a page at `/` or any other extra page fails too.
  expect(built.filter((file) => file.endsWith('.html')).sort()).toEqual(
    languages
      .flatMap((language) => [
        ...paths.map((path) => `${language}/${path}index.html`),
        // Cloudflare answers an unknown address with the nearest file of this name.
        `${language}/404.html`,
      ])
      .sort(),
  );
});

const all = languages.flatMap((language) => [...paths, '404.html'].map((path) => [language, path] as const));

test('every page tells search engines its address in each language', async ({ request }) => {
  for (const [language, path] of all) {
    const response = await request.get(`/${language}/${path}`);
    expect(response.status()).toBe(200);
    const links = (await response.text()).match(/<link rel="alternate"[^>]*>/g) ?? [];

    // The full public address: search engines need it.
    expect(links.map((link) => /hreflang="(.*?)" href="(.*?)"/.exec(link)?.slice(1).join(' ')).sort(), `/${language}/${path}`).toEqual([
      `en https://histoire.vda.it/en/${path}`,
      `fr https://histoire.vda.it/fr/${path}`,
      `it https://histoire.vda.it/it/${path}`,
      `x-default https://histoire.vda.it/en/${path}`,
    ]);
  }
});

test('no page is sent with the mail address in plain text', async ({ request }) => {
  for (const [language, path] of all) {
    const response = await request.get(`/${language}/${path}`);
    expect(response.status()).toBe(200);
    expect((await response.text()).match(plainMail) ?? [], `/${language}/${path}`).toEqual([]);
  }
});
