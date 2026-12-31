import { expect, test } from '@playwright/test';
import it from '../../src/texts/it.json' with { type: 'json' };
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

// Not one of the pages above: it is opened as most visitors open it, with a flight from the home page.
test('the page of the hours, opened from the home page, is not too heavy', async ({ page }) => {
  // Without a graphics card, a busy machine takes long to fly.
  test.setTimeout(180_000);
  const path = '/it/heure-sur-les-montagnes/';
  await page.goto('/it/');
  const way = page.locator('.scene.time').getByRole('link', { name: it.home.pages.time.button, exact: true });
  await way.scrollIntoViewIfNeeded();
  // The visitor has seen the valley that the next page starts with, so it is not loaded again.
  const evening = page.locator('.scene.time .evening img');
  await expect.poll(() => evening.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);

  const files = await checkWeight(page, path, async () => {
    await way.click();
    await page.waitForURL(`**${path}`);
    // More files can come until the mountains are drawn and the flight is over.
    await page.locator('.hours .turn').first().waitFor();
    await page.locator('canvas.flight').waitFor({ state: 'detached' });
  });

  const downloaded = files.map(({ address }) => address);
  for (const file of [/\/ground\.[^/]*bin$/, /\/light\.[^/]*avif$/, /\/hours\/aosta\.json$/, /\/aosta\.[^/]*webp$/]) {
    expect(downloaded).toContainEqual(expect.stringMatching(file));
  }
});

test('/it/mer-de-nuages/ is not too heavy', async ({ page }) => {
  // Without a graphics card, a busy machine takes long to draw the clouds.
  test.setTimeout(180_000);
  // With moving clouds the page never becomes quiet.
  await page.emulateMedia({ reducedMotion: 'reduce' });

  const files = await checkWeight(page, '/it/mer-de-nuages/');

  const downloaded = files.map(({ address }) => address);
  for (const file of [/\.woff2$/, /\/raised-heights\.bin$/, /\/above\.json$/, /\/relief\.[^/]*avif$/]) {
    expect(downloaded).toContainEqual(expect.stringMatching(file));
  }
  expect(downloaded).not.toContainEqual(expect.stringMatching(/\/names\.json$|\/river\./));
});
