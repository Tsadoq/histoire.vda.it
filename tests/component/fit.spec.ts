import { test } from '@playwright/test';
import type { Place } from '../../src/map/surface';
import { canvasOf, expect, patience } from './map';
import { openMapAlone, settle, spotsOf, type KeptWindow } from './map-alone';

test.describe.configure({ timeout: 4 * patience });

/** The second is as high as the free part, from a summit in the north to the south. */
const groups: Place[][] = [
  [
    { x: 496.5, y: 137.2 },
    { x: 355.7, y: 206.7 },
    { x: 671.6, y: 354.2 },
    { x: 283.3, y: 319 },
    { x: 360.6, y: 545.3 },
  ],
  [{ x: 496.5, y: 137.2 }, { x: 480, y: 540 }],
];

test('a flight to several places ends where all show in the part of the map that is free', async ({ page }) => {
  await openMapAlone(page);
  const { width, height } = (await canvasOf(page).boundingBox())!;
  const isWide = width > 860;
  // Beside a card at the right, or above one from below.
  const part = { left: 0, top: 72, right: isWide ? width - 504 : width, bottom: isWide ? height : height / 2 };
  const flyToAll = async (to: Place[]) => {
    await page.evaluate(
      ([to, part]) => (window as unknown as KeptWindow).kept.map.flyToAll(to, part),
      [to, part] as const,
    );
    await settle(page);
  };

  /** Pixels from the outermost of these places to the edge of the part. */
  const gapOf = async (places: Place[]) => {
    const spots = await spotsOf(page, places);
    return Math.min(...spots.flatMap(([x, y]) => [x - part.left, part.right - x, y - part.top, part.bottom - y]));
  };

  for (const places of groups) {
    await flyToAll(places);
    const spots = await spotsOf(page, places);
    expect(await gapOf(places)).toBeGreaterThan(20);
    // Not from farther away than that needs.
    expect(await gapOf(places)).toBeLessThan(60);

    await flyToAll([]);
    expect(await spotsOf(page, places)).toEqual(spots);
  }

  // Outside the region, where the map has no height of its own.
  const outside = [{ x: 363.5, y: 42.2 }];
  await flyToAll(outside);
  expect(await gapOf(outside)).toBeGreaterThan(20);
});
