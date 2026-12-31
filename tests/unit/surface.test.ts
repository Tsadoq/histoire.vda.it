import { expect, test } from 'vitest';
import { groundOf } from '../../src/map/surface';
import { metre } from '../../src/map/view';
import { surfaceOf } from './drawn-surface';

// Cells lie 500 units apart to the east and 323.25 to the south.
const west = surfaceOf(['13.', '15.', '15.']);
const whole = surfaceOf(['111', '111', '111']);

test('the height between the cells follows the ground', () => {
  expect(west.height(0, 0)).toBeCloseTo(1000 * metre);
  expect(west.height(125, 0)).toBeCloseTo(1500 * metre);
  expect(west.height(500, 646.505 / 4)).toBeCloseTo(4000 * metre);
  expect(west.height(250, 646.505)).toBeCloseTo(3000 * metre);
  expect(west.height(250, 646.505 / 4)).toBeCloseTo(2500 * metre);
  expect(west.highest).toBeCloseTo(5000 * metre);
  // Between the last cell and the outside, which has no height.
  expect(west.height(600, 0)).toBeCloseTo(3000 * metre);
  expect(west.height(625, 646.505 / 4)).toBeCloseTo(4000 * metre);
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

test('a place stands on ground of its own, also beside the edge, and without any on the closest edge', () => {
  const corner = surfaceOf(['.1', '19']);
  const beside = { x: 300, y: 0.3 * 646.505 };
  expect(corner.closestInside(beside.x, beside.y)).not.toEqual([beside.x, beside.y]);
  const own = groundOf(corner, beside);
  expect(own.at).toEqual([beside.x, beside.y]);
  // The cell of 9,000 m counts too; on the edge the ground is 1,000 m high.
  expect(own.height).toBeCloseTo(((0.21 * 2 + 0.09 * 9) / 0.51) * 1000 * metre);

  const outside = groundOf(west, { x: 1000, y: 646.505 / 4 });
  expect(outside.at).toEqual([500, 646.505 / 4].map((value) => expect.closeTo(value, 2)));
  expect(outside.height).toBeCloseTo(4000 * metre);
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
  // In the middle of the square with the ridge, and in that of the one before it.
  expect(ridge.broadHeight(500, (30 / 47) * 646.505)).toBeGreaterThan(1500 * metre);
  expect(ridge.broadHeight(500, (18 / 47) * 646.505)).toBeLessThan(1100 * metre);
});
