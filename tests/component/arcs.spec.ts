import { test, type Page } from '@playwright/test';
import type { Goal } from '../../src/map/camera';
import type { ShownName } from '../../src/map/points';
import type { Place } from '../../src/map/surface';
import { canvasOf, differentPixels, expect, patience, photograph, pixelsOf } from './map';
import {
  fly,
  green,
  lose,
  openMapAlone,
  redOf,
  restore,
  settle,
  spotOf,
  spotsOf,
  type KeptWindow,
} from './map-alone';

test.describe.configure({ timeout: 4 * patience });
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

const whole = (page: Page): Goal => ({ ...middle, distance: page.viewportSize()!.width > 860 ? 1100 : 2200 });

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

test('thin red arcs join a place with others, from wherever the camera looks, until they are taken away', async ({ page }) => {
  await openMapAlone(page, '#fff');
  await fly(page, { ...whole(page), pitch: 1.5 });
  const before = await photo(page);
  expect((await redOf(before)).pixels).toHaveLength(0);

  await join(page, relatives.map((relative) => [montClapier, relative]));
  await expectJoined(page, montClapier, relatives, 'from above');
  await expectThin(page, relatives);

  await fly(page, { ...whole(page), pitch: 0.82, azimuth: 0.6 });
  await expectJoined(page, montClapier, relatives, 'from the side');

  // Only what is asked for last.
  await fly(page, { ...whole(page), pitch: 1.5, azimuth: 0 });
  await join(page, [[montClapier, relatives[0]!]]);
  const { follow } = await redOf(await photo(page));
  const [start, ...ends] = await spotsOf(page, [montClapier, ...relatives]);
  expect(ends.map(follow(start!, nearby))).toEqual([true, false, false, false]);

  await join(page, []);
  expect(await differentPixels(before, await photo(page))).toBe(0);
});

test.describe('on a dense screen', () => {
  test.use({ deviceScaleFactor: 2 });

  test('the arcs are as thick as on others', async ({ page }) => {
    await openMapAlone(page, '#fff');
    await fly(page, { ...whole(page), pitch: 1.5 });
    await join(page, relatives.map((relative) => [montClapier, relative]));
    await expectThin(page, relatives);
  });
});

test('a pale edge sets an arc apart from dark ground', async ({ page }) => {
  await openMapAlone(page, '#000');
  // Nothing but ground is in the picture.
  await fly(page, { x: 480, y: 330, distance: 200, azimuth: 0, pitch: 1.5 });
  const lightPixels = async () => {
    const { data } = await pixelsOf(await photo(page));
    let count = 0;
    for (let at = 0; at < data.length; at += 3) if (Math.min(data[at]!, data[at + 1]!, data[at + 2]!) > 90) count++;
    return count;
  };
  expect(await lightPixels()).toBe(0);

  const [west, east] = [{ x: 470, y: 330 }, { x: 490, y: 330 }];
  await join(page, [[west, east]]);
  const [left, right] = await spotsOf(page, [west, east]);
  expect((await lightPixels()) / (right![0] - left![0]), 'pixels on both sides together').toBeGreaterThan(1);
});

test('where arcs lie close together, none cuts through another', async ({ page }) => {
  await openMapAlone(page, '#fff');
  await fly(page, { ...montClapier, distance: 300, pitch: 1.5 });
  // Two that hardly part, and one across them.
  const { x, y } = montClapier;
  const pairs: [Place, Place][] = [
    [montClapier, { x: x - 6, y: y + 40 }],
    [montClapier, { x: x - 4, y: y + 40 }],
    [{ x: x - 25, y: y + 18 }, { x: x + 20, y: y + 22 }],
  ];
  await join(page, pairs);
  const one = await pixelsOf(await photo(page));
  await join(page, [...pairs].reverse());
  const other = await pixelsOf(await photo(page));
  let most = 0;
  one.data.forEach((shade, at) => (most = Math.max(most, Math.abs(shade - other.data[at]!))));
  // The last one drawn would show whole, with its edge over the others.
  expect(most, 'largest difference in shade when the order is turned round').toBeLessThan(12);
});

test('an arc rises above the ground between its ends', async ({ page }) => {
  await openMapAlone(page, '#fff');
  const [west, east] = [{ x: 450, y: 330 }, { x: 510, y: 330 }];
  await fly(page, { x: 480, y: 330, distance: page.viewportSize()!.width > 860 ? 300 : 500, azimuth: 0, pitch: 0.6 });
  await join(page, [[west, east]]);

  await expectJoined(page, west, [east], 'the arc');
  const [left, right] = await spotsOf(page, [west, east]);
  const { pixels } = await redOf(await photo(page));
  const halfway = Math.round((left![0] + right![0]) / 2);
  const top = Math.min(...pixels.filter(([x]) => x === halfway).map(([, y]) => y));
  expect((left![1] + right![1]) / 2 - top, 'pixels above the straight line').toBeGreaterThan(15);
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

test('two names at one place have no arc, and do not disturb the others', async ({ page }) => {
  await openMapAlone(page, '#fff');
  // From the side, where something that rises shows best.
  await fly(page, { ...montClapier, distance: 300, pitch: 0.6 });
  const before = await photo(page);
  await join(page, [[montClapier, montClapier]]);
  expect(await differentPixels(before, await photo(page))).toBe(0);

  await fly(page, { ...whole(page), pitch: 1.5 });
  await join(page, [
    [montClapier, montClapier],
    [montClapier, relatives[1]!],
  ]);
  await expectJoined(page, montClapier, [relatives[1]!], 'the other arc');
  expect(await canvasOf(page).evaluate((canvas: HTMLCanvasElement) => canvas.getContext('webgl2')!.getError())).toBe(0);
});

test('the arcs come back after the browser drops the map, also those given meanwhile', async ({ page }) => {
  await openMapAlone(page, '#fff');
  await fly(page, { ...whole(page), pitch: 1.5 });
  const [one, other] = [relatives.slice(0, 2), relatives.slice(2)].map((some) =>
    some.map((relative): [Place, Place] => [montClapier, relative]),
  ) as [[Place, Place][], [Place, Place][]];
  await join(page, other);
  const expected = await photo(page);
  await join(page, one);
  const before = await photo(page);
  expect(await differentPixels(before, expected)).toBeGreaterThan(0);

  await lose(page);
  await restore(page);
  expect(await differentPixels(before, await photo(page))).toBe(0);

  await lose(page);
  await join(page, other);
  await restore(page);
  expect(await differentPixels(expected, await photo(page))).toBe(0);
});

test('a muted map leaves the red to the arcs, with a grey river and paler ground', async ({ page }) => {
  await openMapAlone(page);
  const mute = async (isMuted: boolean) => {
    await page.evaluate((isMuted) => (window as unknown as KeptWindow).kept.map.mute(isMuted), isMuted);
    await settle(page);
    return photo(page);
  };
  const before = await photo(page);
  const muted = await mute(true);

  const [plain, pale] = [await pixelsOf(before), await pixelsOf(muted)];
  let [river, ground, paler] = [0, 0, 0];
  for (let at = 0; at < plain.data.length; at += 3) {
    const colourOf = ({ data }: typeof plain) => [data[at]!, data[at + 1]!, data[at + 2]!] as const;
    const [was, is] = [colourOf(plain), colourOf(pale)];
    const isNear = (one: readonly number[], other: readonly number[]) => one.every((value, i) => Math.abs(value - other[i]!) < 3);
    if (isNear(was, [200, 16, 46])) {
      river++;
      expect(isNear(is, [158, 163, 173]), `the river is ${is}`).toBe(true);
    } else if (was[0] === was[1] && was[1] === was[2] && was[0] < 230) {
      ground++;
      if (is[0] > was[0]) paler++;
    }
  }
  expect(river).toBeGreaterThan(20);
  expect(paler / ground, 'ground that is paler').toBeGreaterThan(0.95);
  expect((await redOf(muted)).pixels).toHaveLength(0);

  await join(page, [[montClapier, relatives[1]!]]);
  expect((await redOf(await photo(page))).pixels.length).toBeGreaterThan(50);
  await join(page, []);
  expect(await differentPixels(before, await mute(false))).toBe(0);
});
