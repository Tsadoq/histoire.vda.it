import { expect, test } from '@playwright/test';
import { checkWeight } from '../weight';

// For dense screens a page may choose larger pictures.
test.use({ deviceScaleFactor: 2 });

/** Files that each page needs, some of them late: without one of them the page was weighed too early. */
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

// On a desktop, because only Chromium tells the bytes on the wire.
for (const [path, late] of Object.entries(needed)) {
  test(`/it/${path} is not too heavy`, async ({ page }) => {
    const files = await checkWeight(page, `/it/${path}`);

    const downloaded = files.map(({ address }) => address);
    for (const file of [/\.woff2$/, ...late]) {
      expect(downloaded).toContainEqual(expect.stringMatching(file));
    }
  });
}
