import { test, type Page } from '@playwright/test';
import type { Goal } from '../../src/map/camera';
import { canvasOf, differentPixels, expect, patience, photograph } from './map';
import { fly, openMapAlone, settle, spotsOf, surface, type KeptWindow, type ScreenPoint } from './map-alone';

test.describe.configure({ timeout: 4 * patience });
// The camera then takes its new place at once.
test.use({ contextOptions: { reducedMotion: 'reduce' }, actionTimeout: patience });

/** Somewhere in the middle of the valley, seen from close. */
const close: Goal = { x: 480, y: 330, distance: 400, pitch: 1.2 };

/** Where the place looked at stands on the canvas, by the matrix that the map last drew with, and how large that is. */
async function lookAt(page: Page) {
  await settle(page);
  const view = await page.evaluate(() => (window as unknown as KeptWindow).kept.map.viewAt(performance.now()));
  const [[x, y]] = (await spotsOf(page, [view])) as [ScreenPoint];
  const { width, height } = (await canvasOf(page).boundingBox())!;
  return { x, y, width, height, isInValley: surface.height(view.x, view.y) > 0 };
}

async function expectOnCanvas(page: Page, what: string) {
  const { x, y, width, height, isInValley } = await lookAt(page);
  expect(isInValley, `${what}: the place looked at lies in the valley`).toBe(true);
  const isInside = (at: number, end: number) => at > -0.5 && at < end + 0.5;
  expect(isInside(x, width) && isInside(y, height), `${what}: ${x}, ${y} on ${width}x${height}`).toBe(true);
}

test('a flight can put the place looked at elsewhere on the screen, and "whole valley" puts all back', async ({ page }) => {
  await openMapAlone(page);
  const photo = () => photograph(page, 'canvas.map');
  // The view that the still picture shows.
  const start = await photo();

  await fly(page, close);
  const before = await lookAt(page);
  await fly(page, { right: -60, down: -150 });
  const after = await lookAt(page);
  expect(after.x - before.x).toBeCloseTo(-60, 0);
  expect(after.y - before.y).toBeCloseTo(-150, 0);

  await page.evaluate(() => (window as unknown as KeptWindow).kept.map.flyHome());
  await settle(page);
  expect(await differentPixels(start, await photo())).toBe(0);
});

test('a shifted map keeps the valley in the picture through long drags and in a smaller window', async ({ page }) => {
  await openMapAlone(page);
  const { width, height } = page.viewportSize()!;
  await fly(page, { ...close, right: 0.4 * width, down: 0.4 * height });
  const { x, y } = await lookAt(page);
  expect([x / width, y / height].every((share) => share > 0.8), `${x}, ${y} is right and low`).toBe(true);

  for (const [from, to] of [
    [[0.05, 0.5], [0.95, 0.5]],
    [[0.95, 0.5], [0.05, 0.5]],
    [[0.5, 0.05], [0.5, 0.95]],
    [[0.5, 0.95], [0.5, 0.05]],
  ] as const) {
    // More than ten screens in all.
    for (let drags = 0; drags < 12; drags++) {
      await page.mouse.move(from[0] * width, from[1] * height);
      await page.mouse.down();
      await page.mouse.move(to[0] * width, to[1] * height, { steps: 2 });
      await page.mouse.up();
    }
    await expectOnCanvas(page, `after drags to ${to}`);
  }

  await page.setViewportSize({ width: Math.round(width * 0.8), height: Math.round(height * 0.6) });
  await expect.poll(async () => (await lookAt(page)).height).toBeLessThan(height);
  await expectOnCanvas(page, 'in the smaller window');
});
