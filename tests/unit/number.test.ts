import { expect, test } from 'vitest';
import { written } from '../../src/components/home/number';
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
