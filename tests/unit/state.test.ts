import { expect, test } from 'vitest';
import { fromAddress } from '../../src/names/state';

const names = {
  id: ['vda-00014', 'vda-00015'],
  words: {
    kind: ['mountain', 'water'],
    themes: ['animal', 'plant'],
    languages: ['latin', 'french'],
  },
};

const nothing = { name: undefined, themes: [], kinds: [], languages: [] };

test('every part of an address counts, in the order in which it was chosen', () => {
  const address = '#nom=vda-00015&theme=plant&theme=animal&kind=water&language=french&language=not_known';

  expect(fromAddress(address, names)).toEqual({
    name: 'vda-00015',
    themes: ['plant', 'animal'],
    kinds: ['water'],
    languages: ['french', 'not_known'],
  });
});

test.each([
  ['theme', '#theme=dragon&theme=animal', { themes: ['animal'] }],
  ['kind', '#kind=castle&kind=mountain&theme=animal', { kinds: ['mountain'], themes: ['animal'] }],
  ['language', '#language=elvish&language=latin&theme=animal', { languages: ['latin'], themes: ['animal'] }],
  ['name', '#nom=vda-99999&theme=animal', { themes: ['animal'] }],
  ['part', '#colour=red&&nom&theme=animal', { themes: ['animal'] }],
  ['value that belongs to another part', '#theme=mountain&kind=animal&theme=animal', { themes: ['animal'] }],
  ['broken letter', '#nom=%E5%93&theme=%&theme=animal', { themes: ['animal'] }],
])('an unknown %s in an old address is left out and the rest counts', (_, address, known) => {
  expect(fromAddress(address, names)).toEqual({ ...nothing, ...known });
});

test.each(['', '#', '#top'])('the address "%s" chooses nothing', (address) => {
  expect(fromAddress(address, names)).toEqual(nothing);
});
