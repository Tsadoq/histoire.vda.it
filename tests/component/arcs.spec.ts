import { test, type Page } from '@playwright/test';
import type { Goal } from '../../src/map/camera';
import type { ShownName } from '../../src/map/points';
import type { Place } from '../../src/map/surface';
import { differentPixels, expect, patience, photograph } from './map';
import {
  fly,
  green,
  openMapAlone,
  redOf,
  settle,
  spotOf,
  spotsOf,
  type KeptWindow,
} from './map-alone';

test.describe.configure({ timeout: 4 * patience });
test.skip(({ viewport }) => viewport!.width > 860, 'the size of the screen makes no difference');
// The camera then takes its new place at once.
test.use({ contextOptions: { reducedMotion: 'reduce' }, actionTimeout: patience });

// In map units, about where these names stand.
const montClapier: Place = { x: 496.5, y: 137.2 };
/** Clapey, Clapey Giabbies, Clapon and Gran Clapey, in all directions but the north. */
const relatives: Place[] = [
  { x: 355.7, y: 206.7 },
  { x: 671.6, y: 354.2 },
  { x: 283.3, y: 319 },
  { x: 360.6, y: 545.3 },
];
const middle = { x: 477, y: 341 };
/** In the valley floor, with a mountain above the line to a low camera in the north. */
const entreves: Place = { x: 139.6, y: 203.4 };

/** How near to its end an arc has to come, in pixels. */
const nearby = 8;

const photo = (page: Page) => photograph(page, 'canvas.map');

async function join(page: Page, pairs: [Place, Place][]) {
  await page.evaluate((pairs) => (window as unknown as KeptWindow).kept.map.join(pairs), pairs);
  await settle(page);
}

const whole: Goal = { ...middle, distance: 2200 };

async function expectJoined(page: Page, from: Place, others: Place[], what: string) {
  const { follow } = await redOf(await photo(page));
  const [start, ...ends] = await spotsOf(page, [from, ...others]);
  const isReached = follow(start!, nearby);
  expect(ends.map(isReached), what).toEqual(ends.map(() => true));
}

/** Seen from above, where an arc is hardly longer than the straight line. */
async function expectThin(page: Page, ends: Place[]) {
  const [start, ...others] = await spotsOf(page, [montClapier, ...ends]);
  const length = others.reduce((sum, [x, y]) => sum + Math.hypot(x - start![0], y - start![1]), 0);
  const width = (await redOf(await photo(page))).amount / length;
  expect(width, 'width in CSS pixels').toBeGreaterThan(1.2);
  expect(width, 'width in CSS pixels').toBeLessThan(2.4);
}

test.describe('on a dense screen', () => {
  test.use({ deviceScaleFactor: 2 });

  test('thin red arcs join a place with others, from wherever the camera looks, until they are taken away', async ({ page }) => {
    await openMapAlone(page, '#fff');
    await fly(page, { ...whole, pitch: 1.5 });
    const before = await photo(page);
    expect((await redOf(before)).pixels).toHaveLength(0);

    await join(page, relatives.map((relative) => [montClapier, relative]));
    await expectJoined(page, montClapier, relatives, 'from above');
    await expectThin(page, relatives);

    await fly(page, { ...whole, pitch: 0.82, azimuth: 0.6 });
    await expectJoined(page, montClapier, relatives, 'from the side');

    // Only what is asked for last.
    await fly(page, { ...whole, pitch: 1.5, azimuth: 0 });
    await join(page, [[montClapier, relatives[0]!]]);
    const { follow } = await redOf(await photo(page));
    const [start, ...ends] = await spotsOf(page, [montClapier, ...relatives]);
    expect(ends.map(follow(start!, nearby))).toEqual([true, false, false, false]);

    await join(page, []);
    expect(await differentPixels(before, await photo(page))).toBe(0);
  });
});

test('an arc is whole where a mountain stands before it', async ({ page }) => {
  await openMapAlone(page, '#fff');
  await fly(page, { ...entreves, distance: 200, azimuth: Math.PI, pitch: 0.28 });
  const other = { x: entreves.x + 18, y: entreves.y };
  const show = (names: ShownName[]) =>
    page.evaluate((names) => (window as unknown as KeptWindow).kept.map.show(names), names);
  const look = { name: '·', approximate: false, colour: green };
  await show([entreves, other].map((place, at) => ({ ...place, ...look, id: `${at}` })));
  await settle(page);
  expect((await spotOf(page, green)).pixels, 'points before the mountain').toBe(0);
  await show([]);
  await join(page, [[entreves, other]]);
  await expectJoined(page, entreves, [other], 'the arc');
});
