import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { readHeights } from '../../src/map/heights';

const columns = 690;
const rows = 446;
const picture = readFileSync(new URL('heights.png', import.meta.url), 'base64');

/** The heights in metres, which the picture keeps as red × 256 + green. */
function expectedHeights(page: Page) {
  return page.evaluate(async (address) => {
    const image = await createImageBitmap(await (await fetch(address)).blob(), {
      colorSpaceConversion: 'none',
      premultiplyAlpha: 'none',
    });
    const context = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, image.width, image.height);
    return Array.from(
      { length: image.width * image.height },
      (_, cell) => data[cell * 4]! * 256 + data[cell * 4 + 1]!,
    );
  }, `data:image/png;base64,${picture}`);
}

test('every height reaches the browser unchanged', async ({ page }) => {
  await page.goto('/it/');
  const expected = await expectedHeights(page);
  expect(expected).toHaveLength(columns * rows);

  // With this header the browser unpacks the file itself, before the reader does.
  const encoding = await page.evaluate(async () =>
    (await fetch('/data/heights.bin')).headers.get('content-encoding'),
  );
  expect(encoding).toBeNull();

  // No page uses the reader. Its source is enough as long as it calls nothing else of its module.
  await page.addScriptTag({ content: `${readHeights}` });
  const read = await page.evaluate(async () => {
    const heights = await readHeights(await fetch('/data/heights.bin'));
    return { ...heights, metres: Array.from(heights.metres) };
  });

  expect(read).toMatchObject({ columns, rows });
  expect(read.metres).toHaveLength(columns * rows);
  const wrong = expected.flatMap((metres, cell) =>
    read.metres[cell] === metres
      ? []
      : [`column ${cell % columns}, row ${Math.floor(cell / columns)}: ${read.metres[cell]}, not ${metres}`],
  );
  expect(wrong.slice(0, 5), `${wrong.length} wrong heights`).toEqual([]);
});
