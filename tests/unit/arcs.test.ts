import { expect, test } from 'vitest';
import { placeArcs } from '../../src/map/arcs';
import { metre } from '../../src/map/view';
import { surfaceOf } from './drawn-surface';

test('an arc stands on the ground at both ends, and two names at one place have none', () => {
  const surface = surfaceOf(['135', '135', '135']);
  const [west, east] = [{ x: 0, y: 100 }, { x: 1000, y: 200 }];
  const arcs = [...placeArcs([[west, west], [west, east]], surface)];
  expect(arcs).toEqual([0, 1000 * metre, 100, 1000, 5000 * metre, 200].map((value) => expect.closeTo(value, 3)));
});
