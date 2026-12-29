import { test, type Page } from '@playwright/test';
import type { Place } from '../../src/map/cut';
import {
  bestDirectionAt,
  floorSeen,
  framesOf,
  heightLines,
  lineSeen,
  middleOf,
  openMapAlone,
  outlineSeen,
  pitchOf,
  sentOf,
  settle,
  sidesSeen,
  type KeptWindow,
} from './cut';
import { canvasOf, differentPixels, expect, patience, photograph } from './map';

test.describe.configure({ timeout: 4 * patience });
// The camera then takes its new place at once.
test.use({ contextOptions: { reducedMotion: 'reduce' }, actionTimeout: patience });

const degree = Math.PI / 180;
/** In the valley floor. The mountainside to its north is drawn steeper than 60 degrees. */
const valVeny = { x: 86.6, y: 230.5 };
/** A low camera in the north has to look over a mountain that stands between the two. */
const combal = { x: 59.9, y: 251.7 };

/** Looks at a place from this direction; by default so low that the ground in front hides it. */
async function lookAt(page: Page, { x, y }: Place, azimuth: number, distance = 120, pitch = 0.5) {
  await page.evaluate((goal) => (window as unknown as KeptWindow).kept.map.fly(goal), {
    x,
    y,
    azimuth,
    distance,
    pitch,
  });
  await settle(page);
}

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

test('the ground opens at the name, and its wall shows the profile', async ({ page }) => {
  await openMapAlone(page);

  // From the north, through the mountainside, and from two more sides.
  for (const direction of [Math.PI, Math.PI - 40 * degree, 70 * degree]) {
    await lookAt(page, valVeny, direction);
    const before = await photograph(page, 'canvas.map');
    expect(await outlineSeen(page, valVeny, direction), 'before').toBe(0);

    expect(await openCut(page, valVeny, direction)).toBeCloseTo(direction);
    expect(await outlineSeen(page, valVeny, direction), 'open').toBeGreaterThanOrEqual(0.9);

    await closeCut(page);
    expect(await differentPixels(before, await photograph(page, 'canvas.map')), 'pixels that stay').toBe(0);
  }
});

for (const density of [1, 2]) {
  test.describe(() => {
    test.use({ deviceScaleFactor: density });

    test(`a red line runs along the profile and only there, on a screen of density ${density}`, async ({ page }) => {
      await openMapAlone(page);
      await openCut(page, valVeny, Math.PI);
      await lookAt(page, valVeny, Math.PI);
      expect(await lineSeen(page, valVeny, Math.PI)).toBeGreaterThanOrEqual(0.9);

      // Far enough away for the walls at the sides to be in the picture of a phone.
      await lookAt(page, valVeny, Math.PI, 350, 1);
      const sides = await sidesSeen(page, valVeny, Math.PI);
      expect(sides.wall, 'walls at the sides').toBeGreaterThanOrEqual(0.7);
      expect(sides.line, 'red at the sides').toBe(0);
    });
  });
}

test('a thin line marks every 200 m of height on the wall', async ({ page }) => {
  await openMapAlone(page);
  await openCut(page, valVeny, Math.PI);
  await lookAt(page, valVeny, Math.PI);
  const { on, between } = await heightLines(page, valVeny, Math.PI);
  expect(Math.min(on.length, between.length)).toBeGreaterThan(5);
  expect(Math.max(...on)).toBeLessThan(Math.min(...between) - 10);
});

test('without a direction the cut opens in the best one, on the side that is nearer to the present view', async ({ page }) => {
  await openMapAlone(page);
  // The ground that is open already must not count as low.
  await openCut(page, valVeny, Math.PI);
  for (const azimuth of [0, 120 * degree, -120 * degree]) {
    await lookAt(page, valVeny, azimuth);
    const direction = await openCut(page, valVeny);
    expect(Math.abs(Math.sin(direction - bestDirectionAt(valVeny))), `seen from ${azimuth}`).toBeLessThan(0.01);
    expect(Math.cos(direction - azimuth), `seen from ${azimuth}`).toBeGreaterThanOrEqual(0);
  }
});

test('a floor closes the opened ground below', async ({ page }) => {
  await openMapAlone(page);
  const place = { x: 500, y: 300 };
  await lookAt(page, place, 0, 1000, 1.4);
  expect(await floorSeen(page, place, 0), 'before').toBe(0);
  await openCut(page, place, 0);
  expect(await floorSeen(page, place, 0), 'open').toBe(1);
});

test('names leave with the ground on which they stand, and those that it hid appear', async ({ page }) => {
  await openMapAlone(page);
  const [magenta, green] = [[255, 0, 255], [0, 200, 0]] as const;
  const name = { id: 'opened', name: 'Opened', ...valVeny, approximate: false, colour: '#ff00ff' };
  // Twenty map units before the wall.
  const gone = { ...name, id: 'gone', name: 'Gone', y: valVeny.y - 20, colour: '#00c800' };
  const show = () => page.evaluate((names) => (window as unknown as KeptWindow).kept.map.show(names), [name, gone]);
  const written = async () => (await page.locator('.map-labels span').allTextContents()).sort();
  const click = async (point: Awaited<ReturnType<typeof middleOf>>) => {
    expect(point, 'point').toBeDefined();
    await page.mouse.click(...point!);
  };
  const chosen = () => page.evaluate(() => (window as unknown as KeptWindow).kept.chosen);

  await show();
  await lookAt(page, valVeny, Math.PI, 120, 1.4);
  expect(await written()).toEqual(['Gone', 'Opened']);
  const goneAt = await middleOf(page, green);
  await lookAt(page, valVeny, Math.PI);
  expect(await written(), 'behind the ground').not.toContain('Opened');

  await openCut(page, valVeny, Math.PI);
  // Names that are shown while the ground is open must not come back without theirs.
  await show();
  await settle(page);
  expect(await written(), 'open').toEqual(['Opened']);
  expect(await middleOf(page, green), 'point without ground').toBeUndefined();
  await click(await middleOf(page, magenta));
  await expect.poll(chosen).toEqual(['opened']);

  await lookAt(page, valVeny, Math.PI, 120, 1.4);
  await click(goneAt);
  await click(await middleOf(page, magenta));
  await expect.poll(chosen, 'nothing where the other point was').toEqual(['opened', 'opened']);

  await closeCut(page);
  expect(await written(), 'closed again').toEqual(['Gone', 'Opened']);
});

test('a name outside the region leaves with the edge beside which it stands', async ({ page }) => {
  await openMapAlone(page);
  const magenta = [255, 0, 255] as const;
  // On the border. The cut opens the edge that is closest to the first name, not the one closest to the second.
  const border = { x: 437, y: 79.2 };
  const gone = { id: 'gone', name: 'Gone', x: 363.5, y: 42.2, approximate: false, colour: '#ff00ff' };
  const other = { ...gone, id: 'other', name: 'Other', x: 511.3, y: 85.3, colour: '#00c800' };
  await page.evaluate((names) => (window as unknown as KeptWindow).kept.map.show(names), [gone, other]);
  const written = async () => (await page.locator('.map-labels span').allTextContents()).sort();

  await lookAt(page, border, 0, 750, 1.4);
  expect(await written(), 'before').toEqual(['Gone', 'Other']);
  expect(await middleOf(page, magenta), 'point before').toBeDefined();

  await openCut(page, border, -75 * degree);
  expect(await written(), 'open').toEqual(['Other']);
  expect(await middleOf(page, magenta), 'point without an edge').toBeUndefined();

  await closeCut(page);
  expect(await written(), 'closed again').toEqual(['Gone', 'Other']);
  expect(await middleOf(page, magenta), 'point after closing').toBeDefined();
});

test('a name on the border stays when the ground opens at it', async ({ page }) => {
  await openMapAlone(page);
  const magenta = [255, 0, 255] as const;
  // It has ground of its own, though the closest cell is outside. The best direction opens the edge closest to it.
  const border = { x: 550.2, y: 89.7 };
  const name = { id: 'border', name: 'Border', ...border, approximate: false, colour: '#ff00ff' };
  await page.evaluate((names) => (window as unknown as KeptWindow).kept.map.show(names), [name]);
  const best = bestDirectionAt(border);
  for (const direction of [best, best + Math.PI]) {
    await openCut(page, border, direction);
    await lookAt(page, border, direction, 120, 1.4);
    const side = `from ${Math.round(direction / degree)} degrees`;
    expect(await page.locator('.map-labels span').allTextContents(), side).toEqual(['Border']);
    expect(await middleOf(page, magenta), `point ${side}`).toBeDefined();
  }
});

test('the ground that a cut leaves out does not lift the camera', async ({ page }) => {
  await openMapAlone(page);
  const goal = { x: combal.x, y: combal.y, azimuth: Math.PI, distance: 150, pitch: 0.34 };
  await page.evaluate((goal) => (window as unknown as KeptWindow).kept.map.fly(goal), goal);
  await settle(page);
  const lifted = await pitchOf(page);
  expect(lifted, 'with all the ground').toBeGreaterThan(0.4);

  await openCut(page, combal, Math.PI);
  expect(await pitchOf(page), 'open').toBeCloseTo(0.34);
  await closeCut(page);
  expect(await pitchOf(page), 'closed again').toBeCloseTo(lifted);
});

test('nothing goes to the graphics card while the camera moves, and a turn of the cut does', async ({ page }) => {
  await openMapAlone(page);
  const direction = await openCut(page, valVeny);
  await lookAt(page, valVeny, direction);

  const [frames, sent] = [await framesOf(page), await sentOf(page)];
  await page.evaluate(async () => {
    const { kept } = window as unknown as KeptWindow;
    // Without a graphics card, to draw these frames would take most of the time of the test.
    const context = WebGL2RenderingContext.prototype;
    const { drawArrays, drawElements } = context;
    context.drawArrays = context.drawElements = () => {};
    for (const end = kept.frames + 60; kept.frames < end; ) {
      kept.map.turn(0.004, 0);
      await new Promise(requestAnimationFrame);
    }
    Object.assign(context, { drawArrays, drawElements });
  });
  await settle(page);
  expect(await framesOf(page)).toBeGreaterThanOrEqual(frames + 60);
  expect(await sentOf(page), 'sent while the camera moved').toBe(sent);
  // It was open all the time.
  await lookAt(page, valVeny, direction);
  expect(await outlineSeen(page, valVeny, direction)).toBeGreaterThanOrEqual(0.9);

  const settled = await sentOf(page);
  await openCut(page, valVeny, direction + degree);
  expect(await sentOf(page), 'sent for one step').toBeGreaterThan(settled);
});

test('the cut comes back after the browser drops the map, also in a direction given meanwhile', async ({ page }) => {
  await openMapAlone(page);
  const photo = () => photograph(page, 'canvas.map');
  const other = Math.PI - 40 * degree;
  await lookAt(page, valVeny, Math.PI);
  await openCut(page, valVeny, other);
  const turned = await photo();
  await openCut(page, valVeny, Math.PI);
  const before = await photo();
  expect(await differentPixels(turned, before)).toBeGreaterThan(1000);
  expect(await outlineSeen(page, valVeny, Math.PI)).toBeGreaterThanOrEqual(0.9);

  const lose = () =>
    canvasOf(page).evaluate(async (canvas: HTMLCanvasElement) => {
      const { kept } = window as unknown as KeptWindow;
      kept.loss ??= canvas.getContext('webgl2')!.getExtension('WEBGL_lose_context')!;
      const heard = new Promise((resolve) => canvas.addEventListener('webglcontextlost', resolve, { once: true }));
      kept.loss.loseContext();
      await heard;
    });
  const restore = async () => {
    const frames = await framesOf(page);
    await page.evaluate(() => (window as unknown as KeptWindow).kept.loss.restoreContext());
    // WebKit goes on showing the old picture during the loss, so a photo alone would prove nothing.
    await expect.poll(() => framesOf(page), 'frames after the return').toBeGreaterThan(frames);
    await settle(page);
    const error = (canvas: HTMLCanvasElement) => canvas.getContext('webgl2')!.getError();
    expect(await canvasOf(page).evaluate(error), 'WebGL error').toBe(0);
  };

  await lose();
  await restore();
  expect(await differentPixels(before, await photo())).toBe(0);

  await lose();
  await openCut(page, valVeny, other);
  await restore();
  expect(await differentPixels(turned, await photo())).toBe(0);
});
