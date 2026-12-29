/** Takes the pictures that the names page shows until its map is drawn, from the map itself without its names. */
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { dev } from 'astro';
import sharp from 'sharp';
import { starts, startTop } from '../src/map/view.ts';

const output = fileURLToPath(new URL('../src/pictures/', import.meta.url));
const widths = { wide: 1700, small: 1000 };

const server = await dev({ logLevel: 'error', server: { port: 0 } });
const browser = await chromium.launch();
try {
  for (const screen of ['wide', 'small'] as const) {
    const { width, height } = starts[screen].picture;
    // Without the foot the map has exactly the room that the picture takes, and draws it in its own size.
    // It draws twice as many pixels as that, for smooth edges after the picture is made smaller.
    const page = await browser.newPage({ viewport: { width, height: startTop + height }, deviceScaleFactor: 2 });
    await page.route('**/data/names.json', (route) => route.abort());
    await page.goto(`http://localhost:${server.address.port}/it/noms-et-origines/`);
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
    const still = sharp(photo).resize(widths[screen]);
    await still.avif({ quality: 60, effort: 6 }).toFile(`${output}map-${screen}.avif`);
    await still.webp({ quality: 80, effort: 6 }).toFile(`${output}map-${screen}.webp`);
  }
} finally {
  await browser.close();
  await server.stop();
}
