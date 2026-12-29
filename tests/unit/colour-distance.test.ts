import { expect, test } from 'vitest';
import { distance, eyes, labDistance } from './colour-distance';

test('the distance between two colours is the published one', () => {
  // Pairs 1, 9, 11, 16, 19, 25, 29 and 34 of Sharma, Wu and Dalal, "The CIEDE2000 Color-Difference Formula", 2005.
  const pairs: [...Parameters<typeof labDistance>, number][] = [
    [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
    [[50, 2.49, -0.001], [50, -2.49, 0.0009], 7.1792],
    [[50, 2.49, -0.001], [50, -2.49, 0.0011], 7.2195],
    [[50, 2.5, 0], [50, 0, -2.5], 4.3065],
    [[50, 2.5, 0], [56, -27, -3], 31.903],
    [[60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387], 1.2644],
    [[22.7233, 20.0904, -46.694], [23.0331, 14.973, -42.5619], 2.0373],
    [[2.0776, 0.0795, -1.135], [0.9033, -0.0636, -0.5514], 0.9082],
  ];
  for (const [one, other, published] of pairs) {
    expect(labDistance(one, other)).toBeCloseTo(published, 4);
    expect(labDistance(other, one)).toBeCloseTo(published, 4);
  }
});

test('black and white are 100 apart for every eye, red and green much closer without red or green cones', () => {
  for (const eye of Object.values(eyes)) expect(distance('#000000', '#ffffff', eye)).toBeCloseTo(100, 1);
  const between = (eye: keyof typeof eyes) => distance('#d03030', '#6a7a20', eyes[eye]);
  expect(between('all cones')).toBeGreaterThan(40);
  expect(between('no red cones')).toBeLessThan(between('all cones') / 2);
  expect(between('no green cones')).toBeLessThan(between('all cones') / 2);
});
