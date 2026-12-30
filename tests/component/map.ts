import { readFileSync } from 'node:fs';
import { expect as playwrightExpect, test, type Page } from '@playwright/test';
import sharp from 'sharp';
import it from '../../src/texts/it.json' with { type: 'json' };

// Without a graphics card, a busy machine can take many seconds to show the first frame of the map.
export const patience = 30_000;
export const expect = playwrightExpect.configure({ timeout: patience });

export const address = '/it/noms-et-origines/';

const sizeDoesNotMatter = 'the size of the screen makes no difference';
/** For what the code does in the same way on every screen, one size is enough. */
export const onlyWide = (page: Page) => test.skip(page.viewportSize()!.width <= 860, sizeDoesNotMatter);
export const onlyPhone = (page: Page) => test.skip(page.viewportSize()!.width > 860, sizeDoesNotMatter);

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
export async function holdMap(page: Page) {
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/data/heights.bin', async (route) => {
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
