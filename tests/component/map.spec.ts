import { test, type Page } from '@playwright/test';
import sharp from 'sharp';
import fr from '../../src/texts/fr.json' with { type: 'json' };
import it from '../../src/texts/it.json' with { type: 'json' };
import { address, canvasOf, expect, expectMap, holdMap, measure, patience, photograph, pixelsOf, withoutNames, withoutTransitions } from './map';
import { panelOf, withoutWebGL2 } from './name-list';

test.describe.configure({ timeout: 3 * patience });

const texts = { it, fr };

const stillOf = (page: Page) => page.locator('main picture img');
const messageOf = (page: Page, language: keyof typeof texts) =>
  page.getByText(texts[language].names.map.notAvailable, { exact: true });

/** Without a map the list of names is open, over a part of the still picture. */
const closeList = (page: Page, language: keyof typeof texts = 'it') =>
  panelOf(page, language).getByRole('button', { name: texts[language].names.close, exact: true }).click();

/** Opens the page without the names and without transitions, and keeps the first frame of the map. */
async function openMap(page: Page) {
  await withoutNames(page);
  await withoutTransitions(page);
  await page.addInitScript(() => {
    const drawing: { firstFrame?: string } = {};
    Object.assign(window, { drawing });

    const methods = WebGL2RenderingContext.prototype as unknown as Record<string, (...args: unknown[]) => void>;
    for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
      const original = methods[name]!;
      methods[name] = function (this: WebGL2RenderingContext, ...args) {
        original.apply(this, args);
        if (drawing.firstFrame !== undefined) return;
        drawing.firstFrame = '';
        // By then the rest of the frame is drawn, and the browser has not yet emptied the canvas.
        queueMicrotask(() => (drawing.firstFrame = (this.canvas as HTMLCanvasElement).toDataURL()));
      };
    }
  });
  await page.goto(address);
}

/** The first frame of the map, in CSS pixels as the photos. */
async function firstFrameOf(page: Page) {
  const frame = await page.evaluate(() => (window as unknown as { drawing: { firstFrame: string } }).drawing.firstFrame);
  const width = await canvasOf(page).evaluate((canvas) => canvas.clientWidth);
  const small = await sharp(Buffer.from(frame.split(',')[1]!, 'base64')).resize(width).png().toBuffer();
  return `data:image/png;base64,${small.toString('base64')}`;
}

/** A photo of the still picture, once the browser has painted it, which WebKit does some time after loading it. */
async function photographStill(page: Page) {
  await expect(stillOf(page)).toBeInViewport();
  let photo = '';
  await expect(async () => {
    photo = await photograph(page, 'img');
    expect((await measure(photo)).filled).toBeGreaterThan(0.12);
  }).toPass({ timeout: patience });
  return photo;
}

/** Fails when the visitor does not see the still picture, for example under something else or after a moment. */
async function expectStillToStay(page: Page) {
  const still = await photographStill(page);
  // Unlike the photo it changes nothing on the page, except that it ends what is still moving.
  const seen = await page.locator('main').screenshot({ animations: 'disabled' });
  const share = await otherShade(still, `data:image/png;base64,${seen.toString('base64')}`);
  expect(share).toBeLessThan(0.2); // 0.034 at most when measured
}

/** The distance in pixels within which 99 of 100 points of either outline have the other outline. */
async function outlineDistance(...photos: [string, string]) {
  const [one, other] = await Promise.all(
    photos.map(async (photo) => {
      const { data, width, height } = await pixelsOf(photo);
      const inside = (x: number, y: number) => data[(y * width + x) * 3]! > 100;
      const outline: [number, number][] = [];
      for (let y = 1; y < height - 1; y++) {
        for (let x = 1; x < width - 1; x++) {
          if (!inside(x, y)) continue;
          if (!inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1)) outline.push([x, y]);
        }
      }
      return outline;
    }),
  );
  const farthest = (from: [number, number][], to: [number, number][]) => {
    const distances = from
      .map(([x, y]) => to.reduce((least, [u, v]) => Math.min(least, (x - u) ** 2 + (y - v) ** 2), Infinity))
      .sort((a, b) => a - b);
    return Math.sqrt(distances[Math.floor(distances.length * 0.99)] ?? Infinity);
  };
  return Math.max(farthest(one!, other!), farthest(other!, one!));
}

/** The share of the ground in the first photo that has another shade in the second, whatever its fine detail. */
async function otherShade(...photos: [string, string]) {
  const [one, other] = await Promise.all(photos.map(pixelsOf));
  const { width, height } = one!;
  // The means of red, green and blue over 5 by 5 pixels.
  const shade = ({ data }: { data: Buffer }, x: number, y: number) => {
    const sums = [0, 0, 0];
    for (let v = y - 2; v <= y + 2; v++) {
      for (let u = x - 2; u <= x + 2; u++) sums.forEach((_, c) => (sums[c]! += data[(v * width + u) * 3 + c]!));
    }
    return sums.map((sum) => sum / 25);
  };
  let ground = 0;
  let differs = 0;
  for (let y = 2; y < height - 2; y++) {
    for (let x = 2; x < width - 2; x++) {
      if (one!.data[(y * width + x) * 3]! < 100) continue;
      ground++;
      const [here, there] = [shade(one!, x, y), shade(other!, x, y)];
      if (here.some((mean, c) => Math.abs(mean - there[c]!) > 40)) differs++;
    }
  }
  return differs / ground;
}

test.describe('on a dense screen', () => {
  test.use({ deviceScaleFactor: 3 });

  test('the map starts where the still picture was, and is sharp without needless work', { tag: '@phone' }, async ({ page }) => {
    const release = await holdMap(page);
    await openMap(page);
    const still = await photographStill(page);
    release();
    await expectMap(page);

    expect(await outlineDistance(await firstFrameOf(page), still)).toBeLessThanOrEqual(3);
    const map = await photograph(page, 'canvas.map');
    expect(await outlineDistance(map, still)).toBeLessThanOrEqual(3);
    // 0.048 or more with the relief and the river 10 map units too far east.
    expect(await otherShade(map, still)).toBeLessThan(0.02);
    // The share of the river is 0.00099, and 0 without it.
    expect((await measure(map)).red).toBeGreaterThan(0.0007);

    const { drawn, shown } = await canvasOf(page).evaluate((canvas: HTMLCanvasElement) => ({
      drawn: [canvas.width, canvas.height],
      shown: [canvas.clientWidth, canvas.clientHeight],
    }));
    expect(drawn).toEqual(shown.map((length) => length * 2));
  });
});

test('the still picture stays and the page says so when the heights do not load', async ({ page }) => {
  let requests = 0;
  await page.route('**/data/heights.bin', (route) => {
    requests++;
    return route.fulfill({ status: 503, contentType: 'text/html', body: '<p>Service unavailable</p>' });
  });
  await page.clock.install();
  await page.goto(address);
  // Passes over the pauses between the requests.
  await expect(async () => {
    await page.clock.fastForward(4000);
    expect(requests).toBeGreaterThanOrEqual(5);
  }).toPass({ timeout: patience });

  const message = page.getByText(it.names.map.failed, { exact: true });
  await expect(message).toBeInViewport({ ratio: 1 });
  expect(requests).toBe(5);
  // A trial does all the checks of a click, such as what lies on top, without the click.
  await message.click({ trial: true, timeout: patience });
  await closeList(page);
  await expectStillToStay(page);
  await expect(messageOf(page, 'it')).not.toBeVisible();
});

test('without WebGL2 the page keeps the still picture and says why', async ({ page }) => {
  await withoutWebGL2(page);
  const asked: string[] = [];
  page.on('request', (request) => asked.push(new URL(request.url()).pathname));
  await page.goto(address.replace('it', 'fr'));

  await expect(messageOf(page, 'fr')).toBeInViewport({ ratio: 1 });
  await closeList(page, 'fr');
  await expectStillToStay(page);
  // What only the map needs is not downloaded.
  expect(asked).not.toContain('/data/heights.bin');
});

test('the page asks again for names that do not load, then says so beside the buttons of the map', { tag: '@phone' }, async ({ page }) => {
  let requests = 0;
  await page.route('**/data/names.json', (route) => {
    requests++;
    return route.abort();
  });
  await page.goto(address.replace('it', 'fr'));
  const message = page.getByRole('alert');
  await expect(message).toHaveText(fr.names.failed);
  expect(requests).toBe(5);

  await expectMap(page);
  const { x, width } = (await message.boundingBox())!;
  const buttons = (await page.getByRole('button', { name: fr.names.map.closer, exact: true }).boundingBox())!;
  expect(x + width).toBeLessThanOrEqual(buttons.x);
});
