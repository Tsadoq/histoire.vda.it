import { expect, test } from 'vitest';
import { countValues, filterNames, flip, nothing, type FilterNames } from '../../src/names/filter';

const sample: FilterNames = {
  kind: [0, 1, 1, 0, 1, 2],
  themes: [[0], [1, 0], [1], [1], [0], [2]],
  languages: [[], [0, 1], [], [0], [1], [0]],
  words: {
    kind: ['water', 'mountain', 'building'],
    themes: ['plant', 'animal', 'saint_or_religious'],
    languages: ['latin', 'french'],
  },
};

test.each([
  ['nothing', {}, [0, 1, 2, 3, 4, 5]],
  ['one theme or another', { themes: ['animal', 'saint_or_religious'] }, [1, 2, 3, 5]],
  ['no known language', { languages: ['not_known'] }, [0, 2]],
  ['a language or none known', { languages: ['latin', 'not_known'] }, [0, 1, 2, 3, 5]],
  ['all three groups', { themes: ['animal', 'plant'], kinds: ['mountain'], languages: ['latin'] }, [1]],
])('the filter shows the names with %s', (_, chosen, rows) => {
  expect(filterNames(sample, { ...nothing, ...chosen })).toEqual(rows);
});

test('every value has the number of names that it shows', () => {
  expect(countValues(sample, nothing)).toEqual({
    themes: { plant: 3, animal: 3, saint_or_religious: 1 },
    kinds: { water: 2, mountain: 3, building: 1 },
    languages: { latin: 3, french: 2, not_known: 2 },
  });
});

test('the other groups narrow the number of a value, its own group does not', () => {
  expect(countValues(sample, { ...nothing, themes: ['animal'], kinds: ['mountain'] })).toEqual({
    themes: { plant: 2, animal: 2 },
    kinds: { water: 1, mountain: 2 },
    languages: { latin: 1, french: 1, not_known: 1 },
  });
});

test('a flipped value comes last in its group, or goes', () => {
  const choice = { ...nothing, themes: ['plant', 'animal'] };
  expect(flip(choice, 'themes', 'water')).toEqual({ themes: ['plant', 'animal', 'water'] });
  expect(flip(choice, 'themes', 'plant')).toEqual({ themes: ['animal'] });
});
