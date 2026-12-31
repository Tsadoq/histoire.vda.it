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

// From each place, the hour peaks that have a note.
const notesByPlace = {
  aosta: ['vda-01160', 'vda-00156'],
  chatillon: ['vda-00124'],
  'saint-vincent': ['vda-00124'],
  'saint-pierre': ['vda-00174'],
  pallusieux: ['vda-01152'],
};

// Here too, the test of the placeholders shows that the other languages have the same texts.
test('every hour and every hour peak of the page on the hours has its texts', () => {
  const { hourWords, peaksInSentence, notes } = read('it').hours;
  const peaks = [...new Set(Object.values(notesByPlace).flat())];

  expect(hourWords).toEqual(same(['10', '11', '12', '14', '15'], { name: aText, at: aText, itIs: aText }));
  expect(peaksInSentence).toEqual(same(peaks, aText));
  expect(notes).toEqual(
    Object.fromEntries(Object.entries(notesByPlace).map(([place, ids]) => [place, same(ids, aText)])),
  );
});

test('the page on the hours has one title in each language, on the home page too', () => {
  for (const language of languages) {
    const own = read(language);
    expect(own.home.pages.time.title, language).toBe(own.hours.title);
  }
  expect(read('it').hours.title).toBe('L’ora sulle montagne');
});

/** Midday and the hours other than eleven, in digits and in words. Two and three also count things, so only as an hour. */
const otherHours = {
  it: 'mezzogiorno|mezzodì|ora nona|(?:le|alle|delle|dalle|ore) (?:due|tre)|dieci|dodici|quattordici|quindici',
  fr: 'midi|neuvième heure|(?:deux|trois) heures|dix|douze|quatorze|quinze',
  en: 'midday|noon|ninth hour|(?:two|three) (?:o[’\']clock|in the afternoon)|at (?:two|three)(?![\\s-]*\\p{L})|ten|twelve|fourteen|fifteen',
};

// The peak has other hours in other sources; the page gives eleven, from its old name. Bare `nona` is in the peak's name.
test.each(Object.entries(otherHours))('the note on the Becca di Nona in %s names eleven and no other hour', (language, words) => {
  const note = read(language).hours.notes.aosta['vda-00156'];

  expect(note).toMatch(/undici|onze|eleven/i);
  expect(note).not.toMatch(new RegExp(`(?<![\\p{L}\\d])(${words}|2|3|10|12|14|15)(?![\\p{L}\\d])`, 'iu'));
});

// The star file has a licence of its own, which asks to say what was changed.
test('the credit of the stars gives the cut, and the star file is named apart from the licence of the site', () => {
  for (const language of languages) {
    const { changes, ownWork } = read(language).credits;
    for (const number of [/4[.,]6/, /46/, /0[.,]1/]) expect(changes.stars, language).toMatch(number);
    expect(ownWork.notCovered, language).toMatch(/stelle|étoiles|\bstars?\b/i);
  }
  const readme = readFileSync(new URL('../../README.md', import.meta.url), 'utf8');
  expect(readme).toMatch(/^\| `src\/hours\/stars\.json`.*CC BY-SA 4\.0/m);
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

/** Places of the hours page that have one name in every language, and the line under a peak's name: an hour and a height. */
const sameOnHours = [
  ...['chatillon', 'saint-vincent', 'saint-pierre', 'pallusieux'].map((id) => `hours.places.names.${id}`),
  'hours.view.underName',
];

/** A height in metres is written alike in every language. */
const sameOnClouds = ['clouds.cloudTop.height', 'clouds.note.height'];

// The last list of each row: the texts that are rightly the same in both languages.
test.each([
  [
    'fr',
    'it',
    [
      ...sameOnHours,
      ...sameOnClouds,
      'hours.view.compass.northEast',
      'hours.view.compass.east',
      'hours.view.compass.southEast',
      'hours.view.compass.south',
      'hours.peaksInSentence.vda-00156',
      'hours.peaksInSentence.vda-00174',
    ],
  ],
  ['en', 'it', [...sameOnHours, ...sameOnClouds, 'home.drawing.aosta', 'home.drawing.granParadiso', 'hours.places.names.aosta']],
  [
    'en',
    'fr',
    [
      ...sameOnHours,
      ...sameOnClouds,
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

/** What the page of the sea of clouds calls things in each language, and what it never says. */
const cloudWords = {
  it: {
    cloudTop: /limite superiore delle nuvole/i,
    above: /sopra le nuvole/i,
    towns: /paesi e villaggi/i,
    aTown: /paese.*villaggio/i,
    oneTown: '{count} paese o villaggio',
    onePeak: '{count} cima',
    avoided: /(quota|altezza|livello) (delle (nuvole|nubi))|\bal sole\b|centr[oi] abitat[oi]/i,
  },
  fr: {
    cloudTop: /limite supérieure des nuages/i,
    above: /au-dessus des nuages/i,
    towns: /villes et villages/i,
    aTown: /ville.*village/i,
    oneTown: '{count} ville ou village',
    onePeak: '{count} sommet',
    avoided: /(altitude|hauteur|niveau) des nuages|\bau soleil\b|ensoleill|agglomération|centres? habités?/i,
  },
  en: {
    cloudTop: /cloud top/i,
    above: /above the clouds/i,
    towns: /towns and villages/i,
    aTown: /town.*village/i,
    oneTown: '{count} town or village',
    onePeak: '{count} peak',
    avoided: /cloud (height|level)|(height|level|altitude) of the clouds|\bin the sun(shine)?\b|\bsunny\b|\bsunlit\b|\bsettlements?\b/i,
  },
};

test.each(Object.entries(cloudWords))('the page of the sea of clouds and its scene use the agreed words in %s', (language, words) => {
  const { clouds, home, credits } = read(language);
  const scene = home.pages.seaOfClouds;

  expect(clouds.cloudTop.label).toMatch(words.cloudTop);
  expect(scene.text).toMatch(words.cloudTop);
  expect(clouds.cloudTop.sentence).toMatch(words.above);
  expect(clouds.cloudTop.towns.other).toMatch(words.towns);
  expect(clouds.cloudTop.towns.none).toMatch(words.aTown);
  expect(clouds.cloudTop.towns.one).toBe(words.oneTown);
  expect(clouds.cloudTop.peaks.one).toBe(words.onePeak);
  // The licence of the place names, which the files of this page fall under.
  expect(credits.aboveFile).toContain('ODbL');
  const found = [...allTexts(clouds, 'clouds'), ...allTexts(scene, 'home.pages.seaOfClouds')].filter(([, text]) =>
    words.avoided.test(text),
  );
  expect(found).toEqual([]);
});

test.each(languages)('no text in %s is still marked as to be translated', (language) => {
  expect(allTexts(read(language)).filter(([, text]) => /\[(it|fr|en)\]/i.test(text))).toEqual([]);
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
