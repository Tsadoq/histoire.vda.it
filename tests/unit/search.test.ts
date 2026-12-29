import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { createSearch } from '../../src/names/search';

/** Searches made-up places, each given by its own name and its other names. A result is the own name, with the other name that the search shows. */
function searchIn(...places: string[][]) {
  const search = createSearch({ name: places.map(([own]) => own!), otherNames: places.map(([, ...others]) => others) });
  return (typed: string) =>
    search(typed)?.map(({ place, otherName }) => [places[place]![0], ...(otherName ? [otherName] : [])].join(' < '));
}

/** A name as someone types it whose keyboard has no accents and no special letters. */
const typedPlainly = (name: string) =>
  name
    .replaceAll('œ', 'oe')
    .replaceAll('æ', 'ae')
    .replaceAll('ǆ', 'dz')
    .replace(/[’´]/g, "'")
    .normalize('NFD')
    .replace(/\p{M}/gu, '');

// More than 4,000 searches take seconds where the computer has other work.
test('every name and every other name finds its place', { timeout: 60_000 }, () => {
  const names: { name: string[]; otherNames: string[][] } = JSON.parse(
    readFileSync(new URL('../../public/data/names.json', import.meta.url), 'utf8'),
  );
  const search = createSearch(names);

  const lost = names.name.flatMap((own, place) =>
    [own, ...names.otherNames[place]!].filter((name) => !search(typedPlainly(name))?.some((found) => found.place === place)),
  );
  expect(lost).toEqual([]);
});

test.each([
  ['ioet', ['Iœt dou Berdzi']],
  ['IŒT DOU', ['Iœt dou Berdzi']],
  ['campi depraedati', ['Champdepraz < campi deprædati']],
  ['Pont Saint Martin', ['Pont-Saint-Martin']],
  ['pont-saint-martin', ['Pont-Saint-Martin']],
  ['pontsaintmartin', ['Pont-Saint-Martin']],
  ['Glacier de l’Aroletta', ["Glacier de l'Aroletta"]],
  ["Glacier de l'Aroletta", ["Glacier de l'Aroletta"]],
  ['Glacier de l Aroletta', ["Glacier de l'Aroletta"]],
  ['Glacier de lAroletta', ["Glacier de l'Aroletta"]],
  ['Champ de l´Ane', ['Champ de l’Âne']],
  ['Saint Théodule', ['Col de St-Théodule']],
  ['St Théodule', ['Col de St-Théodule']],
  ['Ste-Catherine', ['Couvent de Sainte-Catherine']],
  ['saint', ['Col de St-Théodule', 'Couvent de Sainte-Catherine', 'Pont-Saint-Martin']],
  ['staf', ['Stafel']],
  ['crest', ['Cresta']],
  ['xyzxyz', []],
])('"%s" finds the right places', (typed, found) => {
  const find = searchIn(
    ['Iœt dou Berdzi'],
    ['Champdepraz', 'Champ de pra', 'campi deprædati'],
    ['Pont-Saint-Martin'],
    ["Glacier de l'Aroletta"],
    ['Champ de l’Âne'],
    ['Col de St-Théodule'],
    ['Couvent de Sainte-Catherine'],
    ['Stafel'],
    ['Cresta'],
  );
  expect(find(typed)).toEqual(found);
});

test.each(['', ' ', "'", '’', '-', " - '"])('"%s" is nothing to search for', (typed) => {
  const find = searchIn(['Aosta']);
  expect(find(typed)).toBeUndefined();
  expect(find(`${typed}a`)).toEqual(['Aosta']);
});

test('names that start with the text come first, then those with a word that does, then the rest', () => {
  // The alphabet runs against the order wherever two ways to hold the text meet.
  const find = searchIn(
    ['Place'],
    ['Abel', 'Val Éclacé'],
    ['Acla', 'Petit Lac'],
    ['Ad La Cure'],
    ["Al d'Lac"],
    ['Al-Lac'],
    ['Arpy', 'La Cota'],
    ['La Caplina'],
    ['Lac Noir'],
    ['Lac Bleu'],
    ['(Lac) Vert'],
    ['Lac'],
    ['Lac'],
  );

  expect(find('lac')).toEqual([
    'Lac',
    'Lac',
    '(Lac) Vert',
    'Lac Bleu',
    'Lac Noir',
    // Only without its space.
    'La Caplina',
    'Arpy < La Cota',
    "Al d'Lac",
    'Al-Lac',
    'Ad La Cure',
    'Acla < Petit Lac',
    'Abel < Val Éclacé',
    'Place',
  ]);
});

test('a place whose own name holds the text comes once and without another name', () => {
  const find = searchIn(['Aiguillette de Combal', 'comballis', 'Combal']);

  expect(find('combal')).toEqual(['Aiguillette de Combal']);
});

test('of several other names, the one that fits best is shown and counts', () => {
  const find = searchIn(['Aosta', '(?)', 'Arcombal', 'Val Combal', 'Combal Dessus', 'Combal Damon'], ['Verres', 'Pra Combal']);

  expect(find('combal')).toEqual(['Aosta < Combal Dessus', 'Verres < Pra Combal']);
});
