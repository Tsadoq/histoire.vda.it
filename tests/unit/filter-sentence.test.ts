import { expect, test } from 'vitest';
import type { Language } from '../../src/languages';
import { sentenceOf } from '../../src/names/sentence';
import { texts } from '../../src/texts';

const nothing = { themes: [], kinds: [], languages: [] };

const animal = { themes: ['animal'] };
const threeThemes = { themes: ['water', 'animal', 'plant'] };
const oneOfEach = { themes: ['animal'], kinds: ['mountain'], languages: ['latin'] };
const twoOfTwo = { kinds: ['mountain', 'building'], languages: ['latin', 'not_known'] };

test.each<[Language, string, Partial<typeof oneOfEach>, string]>([
  ['it', 'no value', {}, 'Mostra tutti i luoghi il cui nome parla di qualsiasi cosa, e viene da qualsiasi lingua.'],
  ['it', 'one value', animal, 'Mostra tutti i luoghi il cui nome parla di animali, e viene da qualsiasi lingua.'],
  [
    'it',
    'three values of one group',
    threeThemes,
    'Mostra tutti i luoghi il cui nome parla d’acqua, parla di animali o parla di piante, e viene da qualsiasi lingua.',
  ],
  ['it', 'a value of each group', oneOfEach, 'Mostra le montagne il cui nome parla di animali, e viene dal latino.'],
  [
    'it',
    'two values of two groups',
    twoOfTwo,
    'Mostra le montagne o gli edifici il cui nome parla di qualsiasi cosa, e viene dal latino o viene da una lingua non nota.',
  ],

  ['fr', 'no value', {}, 'Afficher tous les lieux dont le nom évoque n’importe quel thème, et vient de n’importe quelle langue.'],
  ['fr', 'one value', animal, 'Afficher tous les lieux dont le nom évoque les animaux, et vient de n’importe quelle langue.'],
  [
    'fr',
    'three values of one group',
    threeThemes,
    'Afficher tous les lieux dont le nom évoque l’eau, évoque les animaux ou évoque les plantes, et vient de n’importe quelle langue.',
  ],
  ['fr', 'a value of each group', oneOfEach, 'Afficher les montagnes dont le nom évoque les animaux, et vient du latin.'],
  [
    'fr',
    'two values of two groups',
    twoOfTwo,
    'Afficher les montagnes ou les bâtiments dont le nom évoque n’importe quel thème, et vient du latin ou vient d’une langue inconnue.',
  ],

  ['en', 'no value', {}, 'Show all places whose name refers to anything, and comes from any language.'],
  ['en', 'one value', animal, 'Show all places whose name refers to animals, and comes from any language.'],
  [
    'en',
    'three values of one group',
    threeThemes,
    'Show all places whose name refers to water, refers to animals or refers to plants, and comes from any language.',
  ],
  ['en', 'a value of each group', oneOfEach, 'Show mountains whose name refers to animals, and comes from Latin.'],
  [
    'en',
    'two values of two groups',
    twoOfTwo,
    'Show mountains or buildings whose name refers to anything, and comes from Latin or comes from an unknown language.',
  ],
])('the sentence is right in %s for %s', (language, _, chosen, sentence) => {
  const parts = sentenceOf(texts[language], { ...nothing, ...chosen });
  expect(parts.map((part) => (typeof part === 'string' ? part : part.text)).join('')).toBe(sentence);
});

test('each word to change says which value of which group it stands for', () => {
  const parts = sentenceOf(texts.en, { ...nothing, themes: ['animal', 'plant'], languages: ['not_known'] });

  expect(parts.filter((part) => typeof part !== 'string')).toEqual([
    { group: 'kinds', text: 'all places' },
    { group: 'themes', value: 'animal', text: 'refers to animals' },
    { group: 'themes', value: 'plant', text: 'refers to plants' },
    { group: 'languages', value: 'not_known', text: 'comes from an unknown language' },
  ]);
});
