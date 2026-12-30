import { test, type Page } from '@playwright/test';
import type { Place } from '../../src/map/surface';
import { floorSeen, lineSeen, pitchOf, sidesSeen } from './cut';
import { expect, patience } from './map';
import {
  fly,
  green,
  openMapAlone,
  settle,
  spotOf,
  spotsOf,
  type KeptWindow,
  type ScreenPoint,
} from './map-alone';

test.describe.configure({ timeout: 4 * patience });
test.skip(({ viewport }) => viewport!.width > 860, 'the size of the screen makes no difference');
// The camera then takes its new place at once.
test.use({ contextOptions: { reducedMotion: 'reduce' }, actionTimeout: patience });

/** In the valley floor. The mountainside to its north is drawn steeper than 60 degrees. */
const valVeny = { x: 86.6, y: 230.5 };
/** A low camera in the north has to look over a mountain that stands between the two. */
const combal = { x: 59.9, y: 251.7 };

/** Looks at a place from this direction; by default so low that the ground in front hides it. */
const lookAt = (page: Page, { x, y }: Place, azimuth: number, distance = 120, pitch = 0.5) =>
  fly(page, { x, y, azimuth, distance, pitch });

/** Opens the ground at a place, in the best direction unless one is given, and returns the direction. */
async function openCut(page: Page, { x, y }: Place, direction?: number) {
  const used = await page.evaluate(
    ([place, direction]) => (window as unknown as KeptWindow).kept.map.openCut(place, direction),
    [{ x, y }, direction] as const,
  );
  await settle(page);
  return used;
}

async function closeCut(page: Page) {
  await page.evaluate(() => (window as unknown as KeptWindow).kept.map.closeCut());
  await settle(page);
}

test.describe('on a dense screen', () => {
  test.use({ deviceScaleFactor: 2 });

  test('a red line runs along the profile and only there, and a floor closes the opened ground below', async ({ page }) => {
    await openMapAlone(page, '#000');
    await openCut(page, valVeny, Math.PI);
    await lookAt(page, valVeny, Math.PI);
    expect(await lineSeen(page, valVeny, Math.PI)).toBeGreaterThanOrEqual(0.9);

    // Far enough away for the walls at the sides to be in the picture of a phone.
    await lookAt(page, valVeny, Math.PI, 350, 1);
    const sides = await sidesSeen(page, valVeny, Math.PI);
    expect(sides.wall, 'walls at the sides').toBeGreaterThanOrEqual(0.7);
    expect(sides.line, 'red at the sides').toBe(0);

    const place = { x: 500, y: 300 };
    await lookAt(page, place, 0, 1000, 1.4);
    await openCut(page, place, 0);
    expect(await floorSeen(page, place, 0)).toBe(1);
  });
});

test('names leave with the ground on which they stand, and those that it hid appear', async ({ page }) => {
  await openMapAlone(page, '#000');
  const name = { id: 'opened', name: 'Opened', ...valVeny, approximate: false, colour: green };
  // Twenty map units before the wall.
  const gone = { ...name, id: 'gone', name: 'Gone', y: valVeny.y - 20 };
  const show = () => page.evaluate((names) => (window as unknown as KeptWindow).kept.map.show(names), [name, gone]);
  const written = async () => (await page.locator('.map-labels span').allTextContents()).sort();
  const click = async (place: Place) => {
    const [[x, y]] = (await spotsOf(page, [place])) as [ScreenPoint];
    await page.mouse.click(x, y);
  };
  const chosen = () => page.evaluate(() => (window as unknown as KeptWindow).kept.chosen);

  await show();
  await lookAt(page, valVeny, Math.PI, 120, 1.4);
  expect(await written()).toEqual(['Gone', 'Opened']);
  expect((await spotOf(page, green)).pixels).toBeGreaterThan(0);
  await lookAt(page, valVeny, Math.PI);
  expect(await written(), 'behind the ground').not.toContain('Opened');

  await openCut(page, valVeny, Math.PI);
  // Names that are shown while the ground is open must not come back without theirs.
  await show();
  await settle(page);
  expect(await written(), 'open').toEqual(['Opened']);
  const { pixels, left, top, right, bottom } = await spotOf(page, green);
  expect(pixels).toBeGreaterThan(0);
  const [[x, y]] = (await spotsOf(page, [valVeny])) as [ScreenPoint];
  expect(Math.max(x - left, right - x, y - top, bottom - y), 'pixels around the only point').toBeLessThan(15);
  await click(valVeny);
  await expect.poll(chosen).toEqual(['opened']);

  await lookAt(page, valVeny, Math.PI, 120, 1.4);
  await click(gone);
  await click(valVeny);
  await expect.poll(chosen, 'nothing where the other point was').toEqual(['opened', 'opened']);

  await closeCut(page);
  expect(await written(), 'closed again').toEqual(['Gone', 'Opened']);
});

test('a cut opens towards the camera, and the ground that it leaves out does not lift the camera', async ({ page }) => {
  await openMapAlone(page, '#000');
  await lookAt(page, combal, Math.PI, 150, 0.34);
  const lifted = await pitchOf(page);
  expect(lifted, 'with all the ground').toBeGreaterThan(0.4);

  await openCut(page, combal, Math.PI);
  expect(await pitchOf(page), 'open').toBeCloseTo(0.34);
  await closeCut(page);
  expect(await pitchOf(page), 'closed again').toBeCloseTo(lifted);

  // The camera looks from the north.
  expect(Math.cos((await openCut(page, combal)) - Math.PI)).toBeGreaterThanOrEqual(0);
});
