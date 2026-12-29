import { expect, test } from '@playwright/test';
import { languages } from '../../src/languages';
import { paths } from '../pages';
import { checkWeight } from '../weight';

test.skip(({ browserName }) => browserName !== 'chromium', 'only Chromium tells the bytes on the wire');

// For dense screens a page may choose larger pictures.
test.use({ deviceScaleFactor: 2 });

/** Files that a page needs, some of them late: without one of them the page was weighed too early. */
const needed: Record<string, RegExp[]> = {
  '': [/\/day-\d+\.[^/]*avif$/],
  'noms-et-origines/': [
    /\/map-(small|wide)\.[^/]*avif$/,
    /\/heights\.bin$/,
    /\/names\.json$/,
    /\/relief\.[^/]*avif$/,
    /\/river\.[^/]*avif$/,
  ],
};

for (const language of languages) {
  for (const path of [...paths, '404.html']) {
    test(`/${language}/${path} is not too heavy`, async ({ page }) => {
      const files = await checkWeight(page, `/${language}/${path}`);

      const downloaded = files.map(({ address }) => address);
      for (const file of [/\.woff2$/, ...(needed[path] ?? [])]) {
        expect(downloaded).toContainEqual(expect.stringMatching(file));
      }
    });
  }
}
