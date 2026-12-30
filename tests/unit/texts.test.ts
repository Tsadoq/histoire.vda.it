import { globSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { texts } from '../../src/texts';

const languages = ['it', 'fr', 'en'];

// The values of the dataset `aosta-valley-toponyms`: `vocabularies.origin_categories`,
// `vocabularies.types`, and each `location.status` of a place without coordinates.
const themes = [
  'landform',
  'water',
  'rock_or_soil',
  'plant',
  'animal',
  'agriculture_or_pasture',
  'building_or_settlement',
  'craft_or_activity',
  'route_or_boundary',
  'climate_or_exposure',
  'colour_or_appearance',
  'relative_position',
  'time_or_age',
  'ownership_or_law',
  'person',
  'people_or_tribe',
  'saint_or_religious',
  'event_or_legend',
  'older_place_name',
  'other',
  'unknown',
];
const kinds = [
  'mountain',
  'farmland_and_woods',
  'settlement',
  'locality_or_area',
  'water',
  'terrain',
  'building',
  'route',
  'name_type',
];
const statesWithoutPoint = [
  'not_found',
  'several_places',
  'not_a_place',
  'several_candidates',
  'too_large',
];

// The languages are spelt as in the dataset's `vocabularies.languages`.
const languageGroups = {
  latin: ['Latin', 'Vulgar Latin', 'Late Latin', 'Medieval Latin', 'Gallo-Roman', 'Romance'],
  franco_provencal: ['Franco-Provençal', 'Savoyard', 'Valais patois'],
  french: ['French', 'Regional French', 'Old French', 'Middle French', 'Franc-Comtois'],
  germanic: [
    'Germanic',
    'Frankish',
    'Burgundian',
    'Lombardic',
    'Old High German',
    'German',
    'Alemannic German',
    'Walser German',
  ],
  celtic: ['Celtic', 'Proto-Celtic', 'Gaulish', 'Gaelic'],
  pre_roman: ['pre-Latin', 'pre-Celtic', 'pre-Indo-European', 'Ligurian', 'Illyrian'],
  occitan: ['Occitan', 'Old Occitan', 'Provençal', 'Alpine Provençal'],
  italian_and_piedmontese: ['Italian', 'Piedmontese'],
  greek: ['Greek'],
  indo_european: ['Indo-European'],
  semitic: ['Hebrew', 'Aramaic', 'Arabic'],
  spanish: ['Spanish'],
};

const read = (name: string) =>
  JSON.parse(readFileSync(new URL(`../../src/texts/${name}.json`, import.meta.url), 'utf8'));

/** Every text of a file, by its path, such as `themes.animal.name`. */
function allTexts(value: unknown, path = ''): [string, string][] {
  if (typeof value === 'string') return [[path, value]];
  return Object.entries(value as object).flatMap(([key, inner]) =>
    allTexts(inner, path ? `${path}.${key}` : key),
  );
}

const aText = expect.stringMatching(/\S/);
const same = (ids: string[], value: unknown) => Object.fromEntries(ids.map((id) => [id, value]));

test('the site gets the texts of each language from its own file', () => {
  expect(texts).toEqual(Object.fromEntries(languages.map((language) => [language, read(language)])));
});

test('the language groups hold the languages of the dataset', () => {
  expect(read('language-groups')).toEqual(languageGroups);
});

// The test of the placeholders shows that the other languages have the same texts.
test('every value of the dataset has its texts', () => {
  const own = read('it');
  const named = { name: aText, inSentence: aText };

  expect(own.themes).toEqual(same(themes, named));
  expect(own.kinds).toEqual(same(kinds, named));
  expect(own.languageGroups).toEqual(same(Object.keys(languageGroups), named));
  expect(own.noPoint).toEqual(same(statesWithoutPoint, aText));
});

test.each(languages)('no text in %s is empty', (language) => {
  expect(allTexts(read(language)).filter(([, text]) => !text.trim())).toEqual([]);
});

test('a text has the same placeholders in every language', () => {
  const placeholders = (language: string) =>
    allTexts(read(language)).map(([path, text]) => [path, (text.match(/\{\w*\}/g) ?? []).sort()]);

  const italian = Object.fromEntries(placeholders('it'));
  expect(Object.fromEntries(placeholders('fr'))).toEqual(italian);
  expect(Object.fromEntries(placeholders('en'))).toEqual(italian);
});

test.each(languages)('no two values of a filter have the same name in %s', (language) => {
  const own = read(language);

  for (const filter of ['themes', 'kinds', 'languageGroups']) {
    const names = Object.values<{ name: string }>(own[filter]).map(({ name }) => name);
    expect(names, filter).toEqual([...new Set(names)]);
  }
});

// The last list of each row: the texts that are rightly the same in both languages.
test.each([
  ['fr', 'it', []],
  ['en', 'it', ['home.drawing.aosta', 'home.drawing.granParadiso']],
  [
    'en',
    'fr',
    [
      'home.scenes',
      'home.drawing.montBlanc',
      'names.card.source',
      'themes.relative_position.name',
      'kinds.terrain.name',
      'languageGroups.latin.name',
      'languageGroups.occitan.name',
      'credits.licence',
    ],
  ],
])('no text in %s was left as it is in %s', (language, other, shared: string[]) => {
  const others = new Map(allTexts(read(other)));

  const equal = allTexts(read(language)).filter(([path, text]) => others.get(path) === text);
  expect(equal.map(([path]) => path).sort()).toEqual(shared.sort());
});

/** The words for AI and for a translation by a machine, in the three languages. */
const aiWords = [
  // Capitals only: `ai` is an ordinary word in Italian and French. Nor is it a mention in a title in capitals, where more capitals follow.
  /\b(AI(?!\s+\p{Lu}{2})|IA)(?!\p{L})/u,
  // Not the initials of an author.
  /\b(A\.I\.|I\.A\.)(?!\s?\p{Lu}\p{Ll})/u,
  /artificial(ly)? intelligen|intelligenz[ae] artificial|intelligences? artificielle/i,
  /(machine|automatic(ally)?)[- ]translat|(traduzion|tradott|traduction|traduit)\p{L}* automati/iu,
  /language models?|modell[oi] linguistic|modèles? de langage/i,
  // No bare `Claude`, which is a French name.
  /ChatGPT|OpenAI|Anthropic|\bLLMs?\b/i,
];

const mentionsAi = (text: string) => aiWords.some((words) => words.test(text));

test.each(languages)('no text in %s mentions AI or translation', (language) => {
  // No text of the site needs any word for translation.
  const found = allTexts(read(language)).filter(([, text]) => mentionsAi(text) || /translat|tradu|tradott/i.test(text));

  expect(found).toEqual([]);
});

test('nothing written into the pages themselves mentions AI', () => {
  const files = globSync('src/**/*.{astro,tsx}');
  expect(files.length).toBeGreaterThan(0);
  expect(files.filter((file) => mentionsAi(readFileSync(file, 'utf8')))).toEqual([]);
});

test.each(languages)('no explanation in %s mentions AI', (language) => {
  const files = globSync(`public/data/explanations/${language}/*.json`);
  expect(files.length).toBeGreaterThan(0);
  const found = files.flatMap((file) => allTexts(JSON.parse(readFileSync(file, 'utf8')))).filter(([, text]) => mentionsAi(text));

  expect(found).toEqual([]);
});
