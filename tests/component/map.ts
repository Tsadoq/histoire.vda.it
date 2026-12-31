import { readFileSync } from 'node:fs';
import { expect as playwrightExpect, type Page } from '@playwright/test';
import sharp from 'sharp';
import it from '../../src/texts/it.json' with { type: 'json' };

// Without a graphics card, a busy machine can take many seconds to show the first frame of the map.
export const patience = 30_000;
export const expect = playwrightExpect.configure({ timeout: patience });

export const address = '/it/noms-et-origines/';

export const canvasOf = (page: Page) => page.locator('main canvas.map');

export const expectMap = (page: Page) => expect(canvasOf(page)).toHaveCSS('opacity', '1');

export const withoutTransitions = (page: Page) =>
  page.addInitScript(() => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync('* { transition: none !important }');
    document.adoptedStyleSheets.push(sheet);
  });

interface NamesFile {
  id: string[];
  name: string[];
  x: (number | null)[];
  y: (number | null)[];
  exactKind: number[];
  status: number[];
  words: Record<'exactKind' | 'status', string[]>;
}
export const namesFile = JSON.parse(
  readFileSync(new URL('../../public/data/names.json', import.meta.url), 'utf8'),
) as NamesFile;

/** The file with only its first names. */
export const firstNames = (count: number) =>
  Object.fromEntries(
    Object.entries(namesFile).map(([key, column]) => [key, Array.isArray(column) ? column.slice(0, count) : column]),
  );

/** Leaves the map without names, for a look at what else it draws. */
export const withoutNames = (page: Page) =>
  page.route('**/data/names.json', (route) => route.fulfill({ json: firstNames(0) }));

/** The map's area with only the canvas or only the still picture on it, on blue, which neither of them holds. */
export async function photograph(page: Page, shown: 'canvas.map' | 'img') {
  const { x, y, width, height } = (await page.locator('main').boundingBox())!;
  const photo = await page.screenshot({
    clip: { x, y, width, height },
    scale: 'css',
    style: `
      html, body { background: #00f !important }
      /* A transition that runs would win over the rules here. */
      body * { visibility: hidden !important; background: none !important; transition: none !important }
      main ${shown} { visibility: visible !important }`,
  });
  return `data:image/png;base64,${photo.toString('base64')}`;
}

/** The pixels of a photo, red, green and blue; what is transparent in it becomes blue. */
export async function pixelsOf(photo: string) {
  const { data, info } = await sharp(Buffer.from(photo.split(',')[1]!, 'base64'))
    .flatten({ background: '#00f' })
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

/** How many pixels of two photos have not exactly the same colour. */
export async function differentPixels(...photos: [string, string]) {
  const [one, other] = await Promise.all(photos.map(pixelsOf));
  if (one!.width !== other!.width || one!.height !== other!.height) return Infinity;
  let count = 0;
  for (let at = 0; at < one!.data.length; at += 3) {
    if (one!.data.compare(other!.data, at, at + 3, at, at + 3)) count++;
  }
  return count;
}

/** Waits until the map looks as in the photo, to the pixel. */
export const expectPicture = (page: Page, photo: string) =>
  expect.poll(async () => differentPixels(photo, await photograph(page, 'canvas.map')), 'pixels that differ').toBe(0);

/** A photo of the map once it no longer changes. */
export async function photographAtRest(page: Page) {
  let photo = await photograph(page, 'canvas.map');
  await expect(async () => {
    const before = photo;
    photo = await photograph(page, 'canvas.map');
    expect(await differentPixels(before, photo)).toBe(0);
  }).toPass({ timeout: patience });
  return photo;
}

/** A photo of what the map shows after an act that changes the view much. */
export async function photographAfter(page: Page, act: () => Promise<void>) {
  const before = await photograph(page, 'canvas.map');
  await act();
  // The first new frame can be late, or the camera on its way for some time.
  await expect.poll(async () => differentPixels(before, await photograph(page, 'canvas.map'))).toBeGreaterThan(10_000);
  return photographAtRest(page);
}

/** Comes closer, and returns a photo of what the map then shows. */
export const comeCloser = (page: Page) =>
  photographAfter(page, () => page.getByRole('button', { name: it.names.map.closer, exact: true }).click());

/** Keeps the heights, and so the map, from arriving until the returned function is called. */
export async function holdMap(page: Page, heights = 'heights.bin') {
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route(`**/data/${heights}`, async (route) => {
    await released;
    await route.continue();
  });
  return release;
}

/** What can be told from a photo by numbers, as shares between 0 and 1. */
export async function measure(photo: string) {
  const { data, width, height } = await pixelsOf(photo);
  const colours = new Map<number, number>();
  let red = 0;
  for (let at = 0; at < data.length; at += 3) {
    const [r, g, b] = [data[at]!, data[at + 1]!, data[at + 2]!];
    const colour = (r << 16) | (g << 8) | b;
    colours.set(colour, (colours.get(colour) ?? 0) + 1);
    if (Math.abs(r - 200) + Math.abs(g - 16) + Math.abs(b - 46) < 40) red++;
  }
  const pixels = width * height;
  return { filled: 1 - Math.max(...colours.values()) / pixels, red: red / pixels };
}

/** Keeps the first frame of the map, for `firstFrameOf`. Must run before the page opens. */
export const keepFirstFrame = (page: Page) =>
  page.addInitScript(() => {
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

/** The first frame of the map, in CSS pixels as the photos. */
export async function firstFrameOf(page: Page) {
  const frame = await page.evaluate(() => (window as unknown as { drawing: { firstFrame: string } }).drawing.firstFrame);
  const width = await canvasOf(page).evaluate((canvas) => canvas.clientWidth);
  const small = await sharp(Buffer.from(frame.split(',')[1]!, 'base64')).resize(width).png().toBuffer();
  return `data:image/png;base64,${small.toString('base64')}`;
}

export const stillOf = (page: Page) => page.locator('main picture img');

/** A photo of the still picture, once the browser has painted it, which WebKit does some time after loading it. */
export async function photographStill(page: Page) {
  await expect(stillOf(page)).toBeInViewport();
  let photo = '';
  await expect(async () => {
    photo = await photograph(page, 'img');
    expect((await measure(photo)).filled).toBeGreaterThan(0.12);
  }).toPass({ timeout: patience });
  return photo;
}

/** Whether a pixel belongs to the valley or its clouds, however dark, and not to the blue behind them. */
export const isValley = (data: Buffer, at: number) => data[at * 3 + 2]! - data[at * 3]! < 128;

/** The distance in pixels within which a share of the points of either outline, 99 of 100, have the other outline. */
export async function outlineDistance(one: string, other: string, share = 0.99) {
  const [outline, otherOutline] = await Promise.all(
    [one, other].map(async (photo) => {
      const { data, width, height } = await pixelsOf(photo);
      const inside = (x: number, y: number) => isValley(data, y * width + x);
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
    return Math.sqrt(distances[Math.floor(distances.length * share)] ?? Infinity);
  };
  return Math.max(farthest(outline!, otherOutline!), farthest(otherOutline!, outline!));
}

/** The share of the ground in the first photo that has another shade in the second, whatever its fine detail. */
export async function otherShade(...photos: [string, string]) {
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

/** Fails when the visitor does not see the still picture, for example under something else or after a moment. */
export async function expectStillToStay(page: Page) {
  const still = await photographStill(page);
  // Unlike the photo it changes nothing on the page, except that it ends what is still moving.
  const seen = await page.locator('main').screenshot({ animations: 'disabled' });
  const share = await otherShade(still, `data:image/png;base64,${seen.toString('base64')}`);
  expect(share).toBeLessThan(0.2); // 0.047 at most when measured
}
