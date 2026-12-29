import { expect, test } from 'vitest';
import { buildGround, type Ground } from '../../src/map/ground';

type Point = [number, number, number];

const points = (numbers: ArrayLike<number>): Point[] =>
  Array.from({ length: numbers.length / 3 }, (_, i) => [numbers[i * 3]!, numbers[i * 3 + 1]!, numbers[i * 3 + 2]!]);

const inThrees = <T>(list: T[]) => Array.from({ length: list.length / 3 }, (_, i) => list.slice(i * 3, i * 3 + 3));

/** Heights drawn as a map: a digit is so many times 883.52 m, which is 16 map units, and `.` is outside. */
function groundOf(map: string[], step = 1) {
  const metres = map.join('').replaceAll('.', '0').split('').map((digit) => Number(digit) * 883.52);
  // The builder only reads the heights, so that fractions of a metre do no harm.
  return buildGround({ columns: map[0]!.length, rows: map.length, metres: metres as unknown as Uint16Array }, step);
}

/** Twice the area of a triangle seen from above; positive when its corners run against the clock. */
const turn = ([a, b, c]: Point[]) => (b![2] - a![2]) * (c![0] - a![0]) - (b![0] - a![0]) * (c![2] - a![2]);

const trianglesOf = ({ corners, triangles }: Ground) => inThrees(Array.from(triangles, (at) => points(corners)[at]!));

const key = (a: Point, b: Point) => [a, b].map((point) => point.join()).sort().join(' to ');

test('every cell of the region becomes a corner in its place, at its height', () => {
  const { corners } = groundOf(['.12', '345']);

  const expected: Point[] = [[500, 16, 0], [1000, 32, 0], [0, 48, 646.505], [500, 64, 646.505], [1000, 80, 646.505]];
  points(corners).forEach((corner, i) => corner.forEach((value, axis) => expect(value).toBeCloseTo(expected[i]![axis]!, 2)));
  expect(corners).toHaveLength(15);
});

test('a coarser ground takes every second cell in both directions', () => {
  const { corners, triangles } = groundOf(['192939', '999999', '495969', '999999'], 2);

  expect(points(corners).map((corner) => corner.map((value) => Math.round(value)))).toEqual([
    [0, 16, 0], [400, 32, 0], [800, 48, 0], [0, 64, 431], [400, 80, 431], [800, 96, 431],
  ]);
  expect(triangles).toHaveLength(4 * 3);
});

test('the triangles cover the region once, all with the same side up', () => {
  const whole = trianglesOf(groundOf(['111', '111', '111'])).map(turn);
  expect(whole).toHaveLength(8);
  expect(Math.min(...whole)).toBeGreaterThan(0);
  expect(whole.reduce((sum, area) => sum + area / 2, 0)).toBeCloseTo(646_505, 0);

  // With one corner outside, the other three still make a triangle.
  for (const map of [['.1', '11'], ['1.', '11'], ['11', '.1'], ['11', '1.']]) {
    const areas = trianglesOf(groundOf(map)).map(turn);
    expect(areas, map.join('/')).toHaveLength(1);
    expect(areas[0]! / 2, map.join('/')).toBeCloseTo(646_505 / 2, 0);
  }
  expect(groundOf(['1.', '.1']).triangles).toHaveLength(0);
});

test('a wall stands on every edge of the region, also around a hole, and nowhere else', () => {
  const ground = groundOf(['.12345', '123456', '234.67', '345678', '45678.']);

  const sides = new Map<string, number>();
  for (const [a, b, c] of trianglesOf(ground)) {
    for (const side of [key(a!, b!), key(b!, c!), key(c!, a!)]) sides.set(side, (sides.get(side) ?? 0) + 1);
  }
  const edges = [...sides].filter(([, count]) => count === 1).map(([side]) => side);

  const walls = points(ground.walls);
  expect(walls.length % 6).toBe(0);
  const tops: string[] = [];
  for (let i = 0; i < walls.length; i += 6) {
    const wall = walls.slice(i, i + 6);
    const [a, b] = [wall[0]!, wall[2]!];
    tops.push(key(a, b));
    // Two triangles that together fill the space from the edge down to 4 units below the sea.
    const [belowA, belowB] = [a, b].map(([x, , z]): Point => [x, -4, z]) as [Point, Point];
    expect(wall).toEqual([a, belowA, b, b, belowA, belowB]);
  }
  expect(tops.sort()).toEqual(edges.sort());
});
