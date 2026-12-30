import { test, type Page } from '@playwright/test';
import { mapSize } from '../../src/map/ground';
import { grey, isSeen, placeNames, project, sightOf, type Places } from '../../src/map/points';
import { startLens, starts } from '../../src/map/view';
import { valueTexts, type Choice, type Group } from '../../src/names/filter';
import it from '../../src/texts/it.json' with { type: 'json' };
import { contrast } from '../unit/colour-distance';
import { form, opener, openNames, word } from './filter-forms';
import { tabTo } from './keyboard';
import { expect, expectMap, patience, photograph, pixelsOf, withoutTransitions } from './map';
import { surface, type ScreenPoint } from './map-alone';

test.describe.configure({ timeout: 4 * patience });
test.use({ contextOptions: { reducedMotion: 'reduce' }, actionTimeout: patience });

const texts = it.names;
const labels = valueTexts(it);

const eight = ['plant', 'animal', 'landform', 'person', 'rock_or_soil', 'event_or_legend', 'unknown', 'building_or_settlement'];

/** Names made up for these tests, so that no release of the dataset changes what they see. */
const names: Record<Group, string[]>[] = [
  ...[['plant'], ['animal'], ['animal', 'plant']].flatMap((themes) =>
    ['mountain', 'water'].flatMap((kind) => [['latin'], ['not_known']].map((languages) => ({ themes, kinds: [kind], languages }))),
  ),
  ...eight.slice(2).flatMap((theme, at, others) => [
    { themes: [theme], kinds: ['settlement'], languages: ['french'] },
    // The dataset gives the themes of a name in an order of its own.
    { themes: [theme, others[at - 1] ?? 'animal'], kinds: ['settlement'], languages: ['french'] },
  ]),
];

const words = {
  kind: Object.keys(it.kinds),
  themes: Object.keys(it.themes),
  // `not_known` is no word of the dataset.
  languages: Object.keys(it.languageGroups),
  exactKind: ['locality'],
  communes: [],
  agreement: ['single_claim'],
  status: ['located'],
};

/** The names in the first view of the map, far from each other and with no mountain before them. */
function placesFor(width: number, height: number): Places {
  const { view, picture } = starts.wide;
  const sight = sightOf(view, startLens(picture, width, height), width, height, names.length);
  const grid: { x: number; y: number }[] = [];
  for (let y = 40; y < mapSize.height; y += 80) for (let x = 40; x < mapSize.width; x += 80) grid.push({ x, y });
  const free = placeNames(
    grid.map((place, at) => ({ ...place, id: `made-up-${at}`, name: `Nome ${at}`, approximate: false, colour: grey })),
    undefined,
    surface,
  ).filter((place) => surface.height(place.x, place.y) > 0 && isSeen(place, sight, surface));
  if (free.length < names.length) throw new Error('There is no room for the names.');
  return free.slice(0, names.length);
}

/** Opens the page with the made-up names, and a choice in the address. */
async function open(page: Page, chosen: Partial<Choice>) {
  const { width, height } = page.viewportSize()!;
  const places = placesFor(width, height);
  const at = (list: string[], values: string[]) => values.map((value) => list.indexOf(value)).filter((place) => place >= 0);
  const json = {
    id: places.map(({ id }) => id),
    name: places.map(({ name }) => name),
    otherNames: places.map(() => []),
    x: places.map(({ x }) => x),
    y: places.map(({ y }) => y),
    height: places.map(() => 1000),
    kind: names.map(({ kinds }) => at(words.kind, kinds)[0]),
    exactKind: names.map(() => 0),
    themes: names.map(({ themes }) => at(words.themes, themes)),
    languages: names.map(({ languages }) => at(words.languages, languages)),
    communes: names.map(() => []),
    agreement: names.map(() => 0),
    status: names.map(() => 0),
    words,
  };
  await page.route('**/data/names.json', (route) => route.fulfill({ json }));
  await withoutTransitions(page);

  const keys = { themes: 'theme', kinds: 'kind', languages: 'language' };
  const parts = Object.entries(chosen).flatMap(([group, values]) => values.map((value) => [keys[group as Group], value]));
  await openNames(page, `#${new URLSearchParams(parts)}`);
  await form(page, 'buttons').press('Space');
  await expect(form(page, 'buttons')).toBeChecked();
  await expectMap(page);
}

/** The buttons of a chosen value: in the row, and in the panel when that is open. */
const buttons = (page: Page, group: Group, value: string) =>
  page
    .getByRole('main')
    .getByRole('button', { name: new RegExp(`^${labels[group][value]!.name}(?!\\p{L})`, 'u'), pressed: true });

/** The colours of the values in the filter, once there are so many: the ground of the buttons, or the line under the words. */
async function coloursIn(page: Page, how: 'buttons' | 'sentence', group: Group, values: string[], count: number) {
  const colours: Record<string, string> = {};
  await expect(async () => {
    for (const value of values) {
      const found = how === 'buttons' ? buttons(page, group, value) : word(page, labels[group][value]!.inSentence);
      const all = await found.evaluateAll(
        (elements, property) => elements.map((element) => getComputedStyle(element)[property]),
        how === 'buttons' ? ('backgroundColor' as const) : ('textDecorationColor' as const),
      );
      expect(new Set(all).size, `colours of ${value}`).toBe(1);
      colours[value] = all[0]!;
    }
    expect(new Set(Object.values(colours)).size, `colours of the ${group}`).toBe(count);
  }).toPass({ timeout: patience });
  return colours;
}

/** A side of the choice of what colours the points. It stands with the values. */
const colourBy = (page: Page, name: string) =>
  page
    .getByRole('main')
    .getByRole('group', { name: texts.filter.colourBy })
    .getByRole('radio', { name, exact: true });

const rgbOf = (colour: string) => colour.match(/\d+/g)!.slice(0, 3).map(Number);

/** The colour of the pixel in which this place of the photo lies. */
const pixelAt = ({ data, width }: Awaited<ReturnType<typeof pixelsOf>>, [x, y]: ScreenPoint) => {
  const at = (Math.round(y - 0.5) * width + Math.round(x - 0.5)) * 3;
  return [...data.subarray(at, at + 3)];
};

const near = (one: number[], other: number[]) => one.every((part, i) => Math.abs(part - other[i]!) <= 6);

/** Waits until every name that the choice shows has the colour of its value; of several, of the one chosen first. */
async function expectPoints(page: Page, choice: Partial<Choice>, group: Group, colours: Record<string, string>) {
  await expect(async () => {
    const photo = await pixelsOf(await photograph(page, 'canvas.map'));
    const { width, height } = photo;
    const { view, picture } = starts.wide;
    const sight = sightOf(view, startLens(picture, width, height), width, height, names.length);
    const { width: across, height: down } = page.viewportSize()!;
    const seen: string[] = [];
    const wanted: string[] = [];
    placesFor(across, down).forEach((place, i) => {
      const name = names[i]!;
      const isShown = Object.entries(choice).every(([key, values]) => values.some((value) => name[key as Group].includes(value)));
      if (!isShown) return;
      const value = choice[group]!.find((value) => name[group].includes(value))!;
      const pixel = pixelAt(photo, project(place, sight)!);
      const who = `${i}, ${name[group].join(' and ')}: `;
      wanted.push(who + colours[value]);
      seen.push(who + (near(rgbOf(colours[value]!), pixel) ? colours[value] : `rgb(${pixel.join(', ')})`));
    });
    expect(wanted.length).toBeGreaterThanOrEqual(choice[group]!.length);
    expect(seen).toEqual(wanted);
  }).toPass({ timeout: patience });
}

const hexOf = (colour: string) => `#${rgbOf(colour).map((part) => part.toString(16).padStart(2, '0')).join('')}`;

// With the panel open, a button stands in the row and in the panel.
const remove = (page: Page, theme: string) => buttons(page, 'themes', theme).first().press('Space');

test('eight themes have eight colours, the same in the row, the panel, the sentence and on the map, and keep them', async ({ page }) => {
  await open(page, { themes: eight });
  await opener(page).click();
  for (const theme of eight) await expect(buttons(page, 'themes', theme)).toHaveCount(2);
  const colours = await coloursIn(page, 'buttons', 'themes', eight, 8);
  await expectPoints(page, { themes: eight }, 'themes', colours);

  for (const theme of eight) {
    const inks = await buttons(page, 'themes', theme).evaluateAll((all) => all.map((button) => getComputedStyle(button).color));
    for (const ink of inks) {
      expect(contrast(hexOf(ink), hexOf(colours[theme]!)), `contrast of ${theme}`).toBeGreaterThanOrEqual(4.5);
    }
  }

  await page.keyboard.press('Escape');
  await remove(page, 'plant');
  const themes = eight.filter((theme) => theme !== 'plant');
  const { plant, ...left } = colours;
  expect(await coloursIn(page, 'buttons', 'themes', themes, 7)).toEqual(left);
  await form(page, 'sentence').press('Space');
  expect(await coloursIn(page, 'sentence', 'themes', themes, 7)).toEqual(left);
  await expectPoints(page, { themes }, 'themes', left);
});

test('by keyboard the kind of place or the language colours the points', async ({ page }) => {
  const choice = { themes: ['plant', 'animal'], kinds: ['mountain', 'water'], languages: ['latin', 'not_known'] };
  const expectColoured = async (group: Group) => {
    const colours = await coloursIn(page, 'buttons', group, choice[group], 2);
    await expectPoints(page, choice, group, colours);
    for (const other of (['themes', 'kinds', 'languages'] as const).filter((other) => other !== group)) {
      const plain = await coloursIn(page, 'buttons', other, choice[other], 1);
      // Grey would say that these values colour the points, and that there are too many of them.
      expect([...Object.values(colours).map(hexOf), grey]).not.toContain(hexOf(Object.values(plain)[0]!));
    }
  };
  await open(page, choice);
  await expectColoured('themes');

  const [theme, kind, language] = [texts.themeLabel, texts.kindLabel, texts.languageLabel].map((name) =>
    colourBy(page, name),
  );
  await opener(page).press('Enter');
  await expect(theme!).toBeChecked();
  await tabTo(page, theme!);
  await page.keyboard.press('ArrowRight');
  await expect(kind!).toBeChecked();
  await expect(kind!).toBeFocused();
  await expectColoured('kinds');
  // A photo of the map hides the rest of the page, which takes the focus away.
  await kind!.focus();
  await page.keyboard.press('ArrowRight');
  await expect(language!).toBeChecked();
  await expectColoured('languages');

  await language!.focus();
  await page.keyboard.press('Escape');
  await expect(language!).toBeHidden();
  await expect(opener(page)).toBeFocused();
});
