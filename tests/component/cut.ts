import type { Page } from '@playwright/test';
import { bestDirection } from '../../src/map/cut';
import type { Place } from '../../src/map/surface';
import { photograph, pixelsOf } from './map';
import { matrixOf, settle, spotsOf, surface } from './map-alone';

/** The direction of a cut that opens without one, or its opposite. */
export const bestDirectionAt = (place: Place) => bestDirection(surface, place, 0);

/** From where the camera looks, in radians; 0 is from the south, a quarter turn is from the east. */
export async function azimuthOf(page: Page) {
  const matrix = await matrixOf(page);
  return Math.atan2(-matrix[3]!, -matrix[11]!);
}

/** How far to the right of the name the outline of the wall is looked at, in map units. */
const profile = [-8, -7, -6, -5, -4, 4, 5, 6, 7, 8];

/** The share of the outline of the wall through a place that the visitor sees where the ground is. */
export async function outlineSeen(page: Page, { x, y }: Place, direction: number) {
  await settle(page);
  const { data, width } = await pixelsOf(await photograph(page, 'canvas.map'));
  const [sin, cos] = [Math.sin(direction), Math.cos(direction)];
  const spots = await spotsOf(page, profile.map((right) => ({ x: x + cos * right, y: y - sin * right })));
  const seen = spots.filter((spot) => {
    const [across, down] = [Math.round(spot[0]), Math.round(spot[1])];
    const greenAt = (below: number) => (across < 0 || across >= width ? 0 : (data[((down + below) * width + across) * 3 + 1] ?? 0));
    // The ground is painted black, so what is light just below it is the wall. The red line counts as dark.
    return greenAt(6) > 150 && greenAt(-6) <= 150;
  });
  return seen.length / spots.length;
}
