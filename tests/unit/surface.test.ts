import { expect, test } from 'vitest';
import { buildGround } from '../../src/map/ground';
import { createSurface } from '../../src/map/surface';
import { metre } from '../../src/map/view';

/** Heights drawn as a map: a digit is so many times 1,000 m, and `.` is outside. */
function surfaceOf(map: string[]) {
  const metres = Uint16Array.from(map.join('').replaceAll('.', '0'), (digit) => Number(digit) * 1000);
  const heights = { columns: map[0]!.length, rows: map.length, metres };
  return createSurface(heights, buildGround(heights, 1).walls);
}

// Cells lie 500 units apart to the east and 323.25 to the south.
const west = surfaceOf(['13.', '15.', '15.']);
const whole = surfaceOf(['111', '111', '111']);

test('the height between the cells follows the ground', () => {
  expect(west.height(0, 0)).toBeCloseTo(1000 * metre);
  expect(west.height(125, 0)).toBeCloseTo(1500 * metre);
  expect(west.height(500, 646.505 / 4)).toBeCloseTo(4000 * metre);
  expect(west.height(250, 646.505)).toBeCloseTo(3000 * metre);
  expect(west.height(250, 646.505 / 4)).toBeCloseTo(2500 * metre);
  for (const [x, y] of [[1000, 300], [-600, 300], [300, -400], [300, 1000]] as const) expect(west.height(x, y)).toBe(0);
  for (const x of [-600, 1500]) expect(whole.height(x, 0)).toBe(0);
});

test('a place outside the region moves to the closest one on its edge', () => {
  const places = [
    [west, [200, 300], [200, 300]],
    [west, [1000, 300], [500, 300]],
    [west, [1000, 500], [500, 500]],
    [west, [1000, -200], [500, 0]],
    [west, [-400, 100], [0, 100]],
    [west, [-400, 2000], [0, 646.505]],
    [west, [100, 900], [100, 646.505]],
    [whole, [700, -200], [700, 0]],
    [whole, [1500, 100], [1000, 100]],
    [whole, [-500, 600], [0, 600]],
  ] as const;
  for (const [surface, [x, y], expected] of places) {
    expect(surface.closestInside(x, y), `${x}, ${y}`).toEqual(expected.map((value) => expect.closeTo(value, 2)));
  }
});

test('the height of the wider area leaves out a single ridge and what lies outside', () => {
  const row = `${'.'.repeat(24)}${'1'.repeat(24)}`;
  const plain = surfaceOf(Array.from({ length: 48 }, () => row));
  // 23.5 cells from the west, at the edge of the region.
  for (const x of [510, 600, 900, 1000]) expect(plain.broadHeight(x, 300)).toBeCloseTo(1000 * metre);

  const ridge = surfaceOf(Array.from({ length: 48 }, (_, i) => (i === 24 ? '9' : '1').repeat(48)));
  const onRidge = (24 / 47) * 646.505;
  expect(ridge.height(500, onRidge)).toBeCloseTo(9000 * metre);
  expect(ridge.broadHeight(500, onRidge)).toBeLessThan(2000 * metre);
  expect(ridge.broadHeight(500, onRidge)).toBeGreaterThan(1200 * metre);
});
