import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { paths } from '../pages';

const languages = ['it', 'fr', 'en'];

/** The mail address, also with an `@` in the writing of HTML or of a URL, and the start of its link. */
const plainMail = /mailto|mail(@|%40|&(#0*64|#x0*40|commat);)|(@|%40|&(#0*64|#x0*40|commat);)histoire\.vda\.it/gi;

const dist = fileURLToPath(new URL('../../dist/', import.meta.url));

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

for (const path of [...paths, '404.html']) {
  for (const language of languages) {
    test(`/${language}/${path} names its languages`, async ({ page, request }) => {
      const response = await page.goto(`/${language}/${path}`);
      expect(response?.status()).toBe(200);
      await expect(page.locator('html')).toHaveAttribute('lang', language);

      // The attribute as written: search engines need the full public address.
      const links = await page
        .locator('head link[rel="alternate"][hreflang]')
        .evaluateAll((elements) =>
          elements.map((link) => `${link.getAttribute('hreflang')} ${link.getAttribute('href')}`),
        );
      expect(links.sort()).toEqual([
        `en https://histoire.vda.it/en/${path}`,
        `fr https://histoire.vda.it/fr/${path}`,
        `it https://histoire.vda.it/it/${path}`,
        `x-default https://histoire.vda.it/en/${path}`,
      ]);

      for (const link of links) {
        // Asked from the tested site, not from the public one.
        const target = await request.get(new URL(link.split(' ')[1]!).pathname);
        expect(target.status(), link).toBe(200);
      }
    });

    test(`/${language}/${path} is sent without the mail address in plain text`, async ({ request }) => {
      const response = await request.get(`/${language}/${path}`);
      expect(response.status()).toBe(200);
      expect((await response.text()).match(plainMail) ?? []).toEqual([]);
    });
  }
}

for (const language of languages) {
  for (const path of ['', 'credits/', '404.html']) {
    test(`/${language}/${path} has no script`, async ({ page }) => {
      const response = await page.goto(`/${language}/${path}`);
      expect(response?.status()).toBe(200);
      await expect(page.locator('script')).toHaveCount(0);
    });
  }
}
