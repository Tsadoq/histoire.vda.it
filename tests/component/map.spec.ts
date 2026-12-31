import { test, type Page } from '@playwright/test';
import fr from '../../src/texts/fr.json' with { type: 'json' };
import it from '../../src/texts/it.json' with { type: 'json' };
import {
  address,
  canvasOf,
  expect,
  expectMap,
  expectStillToStay,
  firstFrameOf,
  holdMap,
  keepFirstFrame,
  measure,
  otherShade,
  outlineDistance,
  patience,
  photograph,
  photographStill,
  withoutNames,
  withoutTransitions,
} from './map';
import { panelOf, withoutWebGL2 } from './name-list';

test.describe.configure({ timeout: 3 * patience });

const texts = { it, fr };

const messageOf = (page: Page, language: keyof typeof texts) =>
  page.getByText(texts[language].names.map.notAvailable, { exact: true });

/** Without a map the list of names is open, over a part of the still picture. */
const closeList = (page: Page, language: keyof typeof texts = 'it') =>
  panelOf(page, language).getByRole('button', { name: texts[language].names.close, exact: true }).click();

/** Opens the page without the names and without transitions, and keeps the first frame of the map. */
async function openMap(page: Page) {
  await withoutNames(page);
  await withoutTransitions(page);
  await keepFirstFrame(page);
  await page.goto(address);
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
