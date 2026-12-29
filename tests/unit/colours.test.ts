import { expect, test } from 'vitest';
import { grey } from '../../src/map/points';
import { openColours } from '../../src/names/colours';
import { distance, eyes } from './colour-distance';

const eight = ['plant', 'animal', 'water', 'person', 'landform', 'event_or_legend', 'other', 'unknown'];
const ninth = 'time_or_age';

/** The colours after each of these choices, one after the other; what a choice leaves out is empty. */
function coloursAfter(...choices: Partial<Parameters<ReturnType<typeof openColours>['follow']>[0]>[]) {
  const colours = openColours();
  for (const choice of choices) colours.follow({ themes: [], kinds: [], languages: [], colourBy: 'themes', ...choice });
  return (values: string[]) =>
    values.map((value) => {
      const colour = colours.of([value]);
      expect(colour, value).toMatch(/^#[0-9a-f]{6}$/i);
      return colour;
    });
}

const different = (colours: string[]) => new Set(colours).size;

test('every eye can tell the eight colours apart, and them and the grey from the ground and the river', () => {
  const colours = coloursAfter({ themes: eight })(eight);
  expect(colours.map((colour) => colour.toLowerCase())).toEqual(
    expect.arrayContaining(['#c8102e', '#1f6fd1', '#bd8000']),
  );

  // Nine tenths of the ground lie between the first two; the river has the last one while a value is chosen.
  const under = ['#a9a9a9', '#f8f8f8', '#9ea3ad'];
  const pairs = [
    ...colours.flatMap((one, i) => colours.slice(i + 1).map((other) => [one, other] as const)),
    ...[...colours, grey].flatMap((one) => under.map((other) => [one, other] as const)),
  ];
  const tooClose = Object.entries(eyes).flatMap(([name, eye]) =>
    pairs.filter(([one, other]) => distance(one, other, eye) < 10).map((pair) => `${pair.join(' and ')} with ${name}`),
  );
  expect(tooClose).toEqual([]);
});

test('with a ninth value all have one colour, and without the first there are eight again', () => {
  const nine = [...eight, ninth];
  expect(different(coloursAfter({ themes: eight }, { themes: nine })(nine))).toBe(1);

  const left = nine.slice(1);
  const colours = coloursAfter({ themes: eight }, { themes: nine }, { themes: left })(left);
  expect(different(colours)).toBe(8);
  // Those that had a colour before the ninth came have it again.
  expect(colours.slice(0, 7)).toEqual(coloursAfter({ themes: eight })(eight).slice(1));
});

test('nine values that come at once, as from a link, have one colour, and eight of them eight', () => {
  const nine = [...eight, ninth];
  expect(different(coloursAfter({ themes: nine })(nine))).toBe(1);
  expect(different(coloursAfter({ themes: nine }, { themes: nine.slice(1) })(nine.slice(1)))).toBe(8);
});

test('a value keeps its colour when another is removed or added', () => {
  const three = ['plant', 'animal', 'water'];
  const [, animal, water] = coloursAfter({ themes: three })(three);
  const two = ['animal', 'water'];
  expect(coloursAfter({ themes: three }, { themes: two })(two)).toEqual([animal, water]);

  const added = coloursAfter({ themes: three }, { themes: two }, { themes: [...two, 'person'] })([...two, 'person']);
  expect(added.slice(0, 2)).toEqual([animal, water]);
  expect(different(added)).toBe(3);
});

test('a removed value leaves its colour to the next, however many are tried', () => {
  const nine = [...eight, ninth];
  const oneByOne = nine.map((value) => ({ themes: [value] }));
  coloursAfter(...oneByOne)([ninth]);
  expect(different(coloursAfter(...oneByOne, { themes: [ninth, ...eight.slice(1)] })([ninth, ...eight.slice(1)]))).toBe(8);
});

test('a name with several chosen themes has the colour of the one that was chosen first', () => {
  const colours = openColours();
  const chosen = { kinds: [], languages: [], colourBy: 'themes' as const };
  colours.follow({ ...chosen, themes: ['plant', 'animal'] });
  const [plant, animal] = [colours.of(['plant']), colours.of(['animal'])];
  expect(plant).not.toBe(animal);
  expect(colours.of(['animal', 'plant'])).toBe(plant);
  expect(colours.of(['water', 'animal'])).toBe(animal);
  // The open name shows also when the filter leaves it out.
  expect(colours.of(['water'])).toBe(grey);

  // Chosen again, it is the last one.
  colours.follow({ ...chosen, themes: ['animal'] });
  colours.follow({ ...chosen, themes: ['animal', 'plant'] });
  expect(colours.of(['plant', 'animal'])).toBe(animal);
});

test('each group has its own colours and keeps them while another one colours the points', () => {
  // "water" is a theme and a kind.
  const chosen = { themes: ['animal', 'plant', 'water'], kinds: ['water', 'mountain'], languages: ['latin', 'not_known'] };
  const themes = coloursAfter(chosen)(chosen.themes);
  const kinds = coloursAfter(chosen, { ...chosen, colourBy: 'kinds' })(chosen.kinds);
  expect(different(kinds)).toBe(2);
  expect(different(coloursAfter(chosen, { ...chosen, colourBy: 'languages' })(chosen.languages))).toBe(2);

  const fewer = { ...chosen, themes: ['plant', 'water'] };
  const back = coloursAfter(chosen, { ...chosen, colourBy: 'kinds' }, { ...fewer, colourBy: 'kinds' }, fewer);
  expect(back(fewer.themes)).toEqual(themes.slice(1));

  const manyThemes = { ...chosen, themes: [...eight, ninth], colourBy: 'kinds' as const };
  expect(coloursAfter(chosen, manyThemes)(chosen.kinds)).toEqual(kinds);
});

test('without a chosen value in the group that colours, all names have one colour', () => {
  const colours = coloursAfter({ kinds: ['mountain', 'water'] })(['animal', 'plant', 'water', 'person']);
  // The map gives points in this grey a thinner edge.
  expect(colours).toEqual(Array(4).fill(grey));
  // Also before the first choice is known.
  expect(openColours().of(['animal'])).toBe(grey);
});

test('the button and the word of a value get its colour while its group colours', () => {
  const colours = openColours();
  const chosen = { themes: eight, kinds: ['water'], languages: [] };
  colours.follow({ ...chosen, colourBy: 'themes' });
  for (const theme of eight) expect(colours.paint('themes', theme)!['--value']).toBe(colours.of([theme]));
  expect(colours.paint('themes', ninth)).toBeUndefined();
  expect(colours.paint('kinds', 'water')).toBeUndefined();

  colours.follow({ ...chosen, colourBy: 'kinds' });
  expect(colours.paint('kinds', 'water')!['--value']).toBe(colours.of(['water']));
  expect(colours.paint('themes', 'water')).toBeUndefined();
});
