import { expect, test } from 'vitest';
import type { ShownName } from '../../src/map/points';
import { findRelated } from '../../src/names/related';
import { markRelated } from '../../src/names/relatedOnMap';

type Row = { id: string; at?: [x: number, y: number]; themes?: string[]; communes?: number[] };

const themeWords = ['plant', 'water', 'person', 'unknown', 'other'];

/** The columns of `names.json` that count here. */
function columnsOf(rows: Row[]) {
  return {
    id: rows.map(({ id }) => id),
    // Counted from a place inside the map.
    x: rows.map(({ at }) => (at ? 300 + at[0] : null)),
    y: rows.map(({ at }) => (at ? 200 + at[1] : null)),
    themes: rows.map(({ themes = ['plant'] }) => themes.map((theme) => themeWords.indexOf(theme))),
    communes: rows.map(({ communes = [] }) => communes),
    words: { themes: themeWords },
  };
}

test('the other names of the group come nearest first, and those without a position last', () => {
  const names = columnsOf([
    { id: 'far', at: [90, 0] },
    { id: 'lost' },
    { id: 'open', at: [0, 0] },
    { id: 'near', at: [-6, 8] },
    { id: 'gone' },
    { id: 'stranger', at: [1, 0] },
    { id: 'middle', at: [0, 40] },
  ]);
  const families: [string, string[]][] = [
    ['other', ['stranger', 'near']],
    ['word', ['far', 'gone', 'lost', 'middle', 'near', 'open']],
  ];
  expect(findRelated(names, families, 'open')).toEqual({
    reason: 'sameWord',
    names: ['near', 'middle', 'far', 'lost', 'gone'],
  });
});

test('a name without a position has its group in the order of the file, others without one last', () => {
  const names = columnsOf([{ id: 'b', at: [90, 0] }, { id: 'open' }, { id: 'c' }, { id: 'a', at: [1, 0] }]);
  expect(findRelated(names, [['word', ['a', 'b', 'c', 'open']]], 'open')).toEqual({
    reason: 'sameWord',
    names: ['b', 'a', 'c'],
  });
});

test('a name in several groups has the names of all of them, each once', () => {
  const names = columnsOf([
    { id: 'open', at: [0, 0] },
    { id: 'both', at: [3, 0] },
    { id: 'first', at: [2, 0] },
    { id: 'second', at: [1, 0] },
  ]);
  const families: [string, string[]][] = [
    ['bar', ['both', 'first', 'open']],
    ['bar', ['both', 'open', 'second']],
  ];
  expect(findRelated(names, families, 'open')).toEqual({ reason: 'sameWord', names: ['second', 'first', 'both'] });
});

test('a name alone has the six nearest names that share one of its themes', () => {
  const names = columnsOf([
    { id: 'seventh', at: [70, 0], themes: ['plant'] },
    { id: 'sixth', at: [60, 0], themes: ['plant'] },
    { id: 'fifth', at: [0, 50], themes: ['water'] },
    { id: 'open', at: [0, 0], themes: ['plant', 'water'] },
    { id: 'otherTheme', at: [1, 0], themes: ['person'] },
    { id: 'noPosition', themes: ['plant'] },
    { id: 'fourth', at: [-40, 0], themes: ['person', 'water'] },
    { id: 'third', at: [0, -30], themes: ['plant'] },
    { id: 'second', at: [20, 0], themes: ['plant', 'water'] },
    // At the very same place.
    { id: 'first', at: [0, 0], themes: ['water'] },
  ]);
  expect(findRelated(names, [['word', ['first', 'second']]], 'open')).toEqual({
    reason: 'nearest',
    names: ['first', 'second', 'third', 'fourth', 'fifth', 'sixth'],
  });
});

test('a name alone has only names on the map as the nearest, even when there are fewer than six', () => {
  const names = columnsOf([{ id: 'open', at: [0, 0] }, { id: 'noPosition' }, { id: 'near', at: [5, 0] }]);
  expect(findRelated(names, [], 'open')).toEqual({ reason: 'nearest', names: ['near'] });
});

test('a name alone and without a position has up to six names with its theme from its communes', () => {
  const rows: Row[] = [
    { id: 'otherCommune', at: [0, 0], communes: [3] },
    { id: 'otherTheme', at: [0, 0], themes: ['water'], communes: [1] },
    { id: 'a', at: [5, 5], communes: [1] },
    { id: 'open', communes: [1, 2] },
    { id: 'b', communes: [2, 3] },
  ];
  expect(findRelated(columnsOf(rows), [], 'open')).toEqual({ reason: 'sameCommune', names: ['a', 'b'] });

  const more = ['c', 'd', 'e', 'f', 'g'].map((id): Row => ({ id, communes: [1] }));
  expect(findRelated(columnsOf([...rows, ...more]), [], 'open').names).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
});

test('where nothing is shared, there are no names', () => {
  const none = { reason: 'none', names: [] };
  // Two names of unknown origin, or both of the theme `other`, have nothing in common.
  for (const theme of ['unknown', 'other']) {
    const names = columnsOf([
      { id: 'open', at: [0, 0], themes: [theme] },
      { id: 'near', at: [1, 0], themes: [theme] },
    ]);
    expect(findRelated(names, [], 'open'), theme).toEqual(none);
  }

  const withoutCommune = columnsOf([{ id: 'open' }, { id: 'other' }, { id: 'placed', at: [1, 0], communes: [1] }]);
  expect(findRelated(withoutCommune, [], 'open')).toEqual(none);
});

test('on the map only names from the same word get a colour of their own, and only without a chosen value', () => {
  const [open, relative, other] = ['open', 'relative', 'other'].map((id) => (
    { id, name: id, x: 0, y: 0, approximate: false, colour: '#123456' }
  )) as [ShownName, ShownName, ShownName];
  const mark = (reason: 'sameWord' | 'nearest', isFiltered = false) =>
    markRelated([open, relative, other], 'open', { reason, names: ['relative'] }, isFiltered);
  const [marked, markedToo, ...rest] = mark('sameWord');
  expect(marked!.colour).not.toBe(open.colour);
  expect(markedToo!.colour).toBe(marked!.colour);
  expect(rest).toEqual([{ ...other, isRelated: false }]);
  const inOwnColours = [{ ...open, isRelated: true }, { ...relative, isRelated: true }, { ...other, isRelated: false }];
  expect(mark('nearest')).toEqual(inOwnColours);
  expect(mark('sameWord', true)).toEqual(inOwnColours);
});
