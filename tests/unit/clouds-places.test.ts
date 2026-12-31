import { expect, test } from 'vitest';
import { grey } from '../../src/map/points';
import { metre } from '../../src/map/view';
import { type Columns, isAbove, numbersAt, readPlaces } from '../../src/clouds/places';

const columns: Columns = {
  id: ['high-peak', 'peak', 'low-peak', 'high-town', 'town', 'high-village', 'village', 'low-village'],
  name: ['Mont Emilius', 'Mont Mary', 'Mont Torretta', 'Cogne', 'Aosta', 'Chamois', 'Cheney', 'Bard'],
  x: [1, 2, 3, 4, 5, 6, 7, 8],
  y: [11, 12, 13, 14, 15, 16, 17, 18],
  height: [3558, 1501, 1500, 1534, 1500, 1815, 1501, 1499],
  kind: [0, 0, 0, 1, 1, 2, 2, 2],
  // From 90 percent at 300 m to 0 at 4,800 m, another number at each step.
  land: Array.from({ length: 451 }, (_, step) => 90 - step / 5),
};

test('a place has what its row says and stands at its own height, in the order of the file', () => {
  const places = readPlaces(columns);
  expect(places.map(({ id }) => id)).toEqual(columns.id);
  expect(places[3]).toEqual({
    id: 'high-town',
    name: 'Cogne',
    x: 4,
    y: 14,
    metres: 1534,
    ownHeight: 1534 * metre,
    kind: 1,
    approximate: false,
    colour: grey,
  });
});

test('a place exactly at the cloud top is not above it', () => {
  const above = readPlaces(columns).filter((place) => isAbove(place, 1500));
  expect(above.map(({ id }) => id)).toEqual(['high-peak', 'peak', 'high-town', 'high-village', 'village']);
});

test('the numbers follow the same rule, count both kinds of towns and give the land at that height', () => {
  expect(numbersAt(1500, columns)).toEqual({ land: 66, peaks: 2, towns: 3 });
  expect(numbersAt(300, columns)).toEqual({ land: 90, peaks: 3, towns: 5 });
  expect(numbersAt(4800, columns)).toEqual({ land: 0, peaks: 0, towns: 0 });
});
