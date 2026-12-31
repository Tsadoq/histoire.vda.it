/** Takes the pictures that the pages with the map show until it is drawn, from the map itself without its names. */
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { type Browser, chromium } from '@playwright/test';
import { dev } from 'astro';
import sharp from 'sharp';
import { low, lowScreen, small, wide } from '../src/clouds/opening.ts';
import { smallScreen, starts, startTop } from '../src/map/view.ts';

interface Size {
  width: number;
  height: number;
}

interface Still {
  /** The part of the file name after that of the page. */
  screen: string;
  /** The media queries that are true on this screen. */
  queries: string[];
  view: Size;
  /** Of the file, in pixels. */
  width: number;
}

interface Box extends Size {
  left: number;
  top: number;
}

const output = fileURLToPath(new URL('../src/pictures/', import.meta.url));
const density = 2;

const names: Still[] = [
  { screen: 'wide', queries: [], view: starts.wide.picture, width: 1700 },
  { screen: 'small', queries: [smallScreen], view: starts.small.picture, width: 1000 },
];
const clouds: Still[] = [
  { screen: 'wide', queries: [], view: wide.picture, width: 1700 },
  { screen: 'small', queries: [smallScreen], view: small.picture, width: 1000 },
  { screen: 'low', queries: [smallScreen, lowScreen], view: low.picture, width: 800 },
];

/** Photographs the first frame of the map. `places` is the file with the names, which then stay away. */
async function photograph(browser: Browser, address: string, places: string, { queries, view }: Still) {
  const { width, height } = view;
  // Without the foot the map has exactly the room that the view takes, and draws it in its own size.
  // It draws twice as many pixels as that, for smooth edges after the picture is made smaller.
  const page = await browser.newPage({
    viewport: { width, height: startTop + height },
    deviceScaleFactor: density,
    // Clouds that move would not stay as in the first frame.
    reducedMotion: 'reduce',
  });
  // The window is larger than the screen that the view is for.
  await page.addInitScript(
    ([known, queries]) => {
      const ask = window.matchMedia.bind(window);
      window.matchMedia = (query) => {
        const answer = ask(query);
        if (known.includes(query)) Object.defineProperty(answer, 'matches', { value: queries.includes(query) });
        return answer;
      };
    },
    [[smallScreen, lowScreen] as string[], queries] as const,
  );
  await page.route(`**/data/${places}`, (route) => route.abort());
  await page.goto(address);
  await page.locator('footer').evaluate((footer) => footer.remove());
  await page.locator('canvas.map.drawn').waitFor();
  const photo = await page.screenshot({
    clip: { x: 0, y: startTop, width, height },
    omitBackground: true,
    style: `
      html, body { background: none !important }
      body * { visibility: hidden !important; transition: none !important }
      canvas.map { visibility: visible !important; opacity: 1 !important }`,
  });
  await page.close();
  return photo;
}

async function write(photo: Buffer, name: string, width: number) {
  const still = sharp(photo).resize(width);
  await still.avif({ quality: 60, effort: 6 }).toFile(`${output}${name}.avif`);
  await still.webp({ quality: 80, effort: 6 }).toFile(`${output}${name}.webp`);
}

/** Where the valley lies in a picture, in its pixels, and the size of the picture. */
async function findValley(picture: Buffer | string): Promise<{ valley: Box; size: Size }> {
  const { width, height } = await sharp(picture).metadata();
  const shape = await sharp(picture).extractChannel('alpha').threshold(128).png().toBuffer();
  const { info } = await sharp(shape).trim({ background: '#000' }).toBuffer({ resolveWithObject: true });
  const valley = { left: -info.trimOffsetLeft!, top: -info.trimOffsetTop!, width: info.width, height: info.height };
  return { valley, size: { width, height } };
}

/**
 * Cuts out the part of the photo that has as much room around the valley as the picture of the home page: the browser
 * lays one on the other when the page opens.
 */
async function cutLikeHome(photo: Buffer) {
  const home = await findValley(`${output}clouds-high-1700.avif`);
  const { valley, size } = await findValley(photo);
  const width = Math.round((valley.width * home.size.width) / home.valley.width);
  const height = Math.round((valley.height * home.size.height) / home.valley.height);
  const left = Math.round(valley.left - (home.valley.left / home.size.width) * width);
  const top = Math.round(valley.top - (home.valley.top / home.size.height) * height);

  // The part can reach beyond the photo.
  const room = Math.max(0, -left, -top, left + width - size.width, top + height - size.height);
  const wider = await sharp(photo)
    .extend({ left: room, top: room, right: room, bottom: room, background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();
  const picture = await sharp(wider).extract({ left: left + room, top: top + room, width, height }).png().toBuffer();
  return { picture, part: { left, top, width, height } };
}

const server = await dev({ logLevel: 'error', server: { port: 0 } });
const browser = await chromium.launch();
const site = `http://localhost:${server.address.port}/it/`;
try {
  for (const still of names) {
    const photo = await photograph(browser, `${site}noms-et-origines/`, 'names.json', still);
    await write(photo, `map-${still.screen}`, still.width);
  }

  let css = '/* Written by `npm run still`: the size of each opening view, and the part of it in the picture, from its middle. */\n';
  for (const still of clouds) {
    const { width, height } = still.view;
    const photo = await photograph(browser, `${site}mer-de-nuages/`, 'above.json', still);
    const { picture, part } = await cutLikeHome(photo);
    await write(picture, `clouds-map-${still.screen}`, still.width);

    const rule = `.clouds-still {
  --view-width: ${width};
  --view-height: ${height};
  --left: ${part.left / density - width / 2};
  --top: ${part.top / density - height / 2};
  --width: ${part.width / density};
  --height: ${part.height / density};
}`;
    const query = still.queries.at(-1);
    css += query ? `\n@media ${query} {\n${rule.replace(/^/gm, '  ')}\n}\n` : `${rule}\n`;
  }
  await writeFile(`${output}clouds-map.css`, css);
} finally {
  await browser.close();
  await server.stop();
}
