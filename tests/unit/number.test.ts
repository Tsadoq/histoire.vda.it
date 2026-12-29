import { expect, test } from 'vitest';
import { counted, written } from '../../src/number';
import { languages } from '../../src/languages';
import { texts } from '../../src/texts';

test.each(languages)('a number in %s looks like those in the texts', (language) => {
  expect(texts[language].home.pages.fourThousanders.text).toContain(written(language, 4000));
});

test.each([
  ['it', '2.365'],
  ['fr', '2\u00a0365'],
  ['en', '2,365'],
] as const)('a number in %s has its separator', (language, expected) => {
  expect(written(language, 2365)).toBe(expected);
});

test.each([
  ['en', 1, '1 name'],
  ['en', 2365, '2,365 names'],
  ['en', 0, '0 names'],
  ['fr', 0, '0 nom'],
] as const)('in %s, %i has the right words', (language, number, expected) => {
  expect(counted(language, texts[language].names.filter.count, number)).toBe(expected);
});
