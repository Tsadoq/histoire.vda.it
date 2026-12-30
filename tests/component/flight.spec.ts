import { expect, test, type Page } from '@playwright/test';
import sharp from 'sharp';
import { bundleStage } from './bundle';
import type * as Stage from './flight.stage';

declare const stage: typeof Stage;

// With one pixel for each CSS pixel, the flight could not give a slow device fewer of them.
test.use({ deviceScaleFactor: 2 });

/** Examples of how the page opens in Aosta, with the sun over Becca di Nona. Its window is 45 pixels higher: the foot takes them. */
const desktop = { centre: 147.66, pixelsPerDegree: 9.294, horizon: 661 };
const phone = { centre: 147.66, pixelsPerDegree: 7.011, horizon: 535 };
/** The same when the bars of the browser take 50 pixels: `View.tsx` keeps the room above the mountains and scales the rest. */
const lowPhone = { ...phone, pixelsPerDegree: 6.279, horizon: 485 };

/** Opens an empty page that has the stage and its files. */
async function openStage(page: Page) {
  const { code, files } = await bundleStage('flight.stage.ts');
  await page.route('**/stage/*', (route) => route.fulfill({ body: files.get(new URL(route.request().url()).pathname) }));
  await page.route('**/flight-alone', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><title>Flight</title><body>',
    }),
  );
  await page.goto('/flight-alone');
  await page.addScriptTag({ content: code });
}

/** The page as it looks, and where it lets through what is behind it. */
async function photograph(page: Page) {
  const photo = sharp(await page.screenshot({ omitBackground: true, scale: 'css' })).ensureAlpha();
  const { data, info } = await photo.raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}
type Photo = Awaited<ReturnType<typeof photograph>>;

/** For each column, how far down the mountains begin: where they cover half of what is behind them. */
const outlineOf = ({ data, width, height }: Photo) =>
  Array.from({ length: width }, (_, column) => {
    const cover = (row: number) => data[(row * width + column) * 4 + 3]! / 255;
    const row = Array.from({ length: height }, (_, row) => row).findIndex((row) => cover(row) > 0.5);
    if (row <= 0) return NaN;
    return row - (cover(row) - 0.5) / (cover(row) - cover(row - 1));
  });

/** How far two photos differ over the same sky, from 0 to 255: the mean over all that the second one shows. */
function colourDifference(one: Photo, other: Photo) {
  const sky = [140, 180, 230];
  let [sum, count] = [0, 0];
  for (let at = 0; at < other.data.length; at += 4) {
    if (!other.data[at + 3]) continue;
    count += 3;
    sky.forEach((behind, channel) => {
      const over = ({ data }: Photo) => behind + ((data[at + channel]! - behind) * data[at + 3]!) / 255;
      sum += Math.abs(over(one) - over(other));
    });
  }
  return sum / count;
}

/** Flies to the view, and gives the last frame. */
async function land(page: Page, ...asked: Parameters<typeof Stage.flyTo>) {
  const { jump, ...flight } = await page.evaluate((asked) => stage.flyTo(...asked), asked);
  // The flight takes over from the start picture; one that begins 5 pixels away from it makes 4 to 6.
  expect(jump).toBeLessThanOrEqual(1);
  // The last picture has to stay, since the page fades it out.
  expect(flight).toEqual({ ended: 'landed', begun: 1, drawnAfter: 0, isFreed: false, leftUnused: true });
  return photograph(page);
}

/** How far the last frame is from the skyline picture as the page shows it: the outline in degrees, and the colours. */
async function compare(page: Page, landed: Photo, view: Stage.View) {
  await page.evaluate((view) => stage.showSkyline(view), view);
  const skyline = await photograph(page);

  const rows = outlineOf(skyline);
  const degrees = outlineOf(landed).map((row, column) => Math.abs(row - rows[column]!) / view.pixelsPerDegree);
  expect(degrees).toHaveLength(page.viewportSize()!.width);
  return {
    mean: degrees.reduce((sum, value) => sum + value) / degrees.length,
    worst: Math.max(...degrees),
    colour: colourDifference(landed, skyline),
  };
}

function expectSame({ mean, worst, colour }: Awaited<ReturnType<typeof compare>>) {
  expect(mean).toBeLessThanOrEqual(0.1);
  expect(worst).toBeLessThanOrEqual(0.25);
  // The page and the graphics card scale the picture in different ways, which alone makes 1.1 to 1.9.
  expect(colour).toBeLessThanOrEqual(2.5);
}

test('the flight begins on the start picture and lands on the page, on the outline and the colours of its skyline', async ({ page }) => {
  // Two flights of four seconds each, or 80 frames where a frame takes long: without a graphics card, on a busy computer.
  test.setTimeout(180_000);
  await openStage(page);

  await page.setViewportSize({ width: 1440, height: 855 });
  expectSame(await compare(page, await land(page, desktop), desktop));

  // A page that looks 0.3 degrees further, and becomes lower on the way, gets a flight that follows it.
  await page.setViewportSize({ width: 390, height: 799 });
  const turned = { ...lowPhone, centre: phone.centre + 0.3 };
  const landed = await land(page, { ...phone, centre: turned.centre }, { lower: { by: 50, view: turned } });
  expectSame(await compare(page, landed, turned));
  // The measure tells the turn.
  expect((await compare(page, landed, lowPhone)).worst).toBeGreaterThan(0.25);

  // Whatever else ends the flight stops the drawing.
  for (const interruption of ['tapped', 'resized', 'lost', 'failed'] as const) {
    const flight = await page.evaluate(([view, interruption]) => stage.flyTo(view, { interruption }), [phone, interruption] as const);
    expect(flight).toMatchObject({ ended: interruption, drawnAfter: 0, isFreed: true, leftUnused: true });
  }
});
