import { test, type Locator, type Page } from '@playwright/test';
import { mapSize } from '../../src/map/ground';
import { grey, isSeen, placeNames, project, sightOf, type Places } from '../../src/map/points';
import { startLens, starts } from '../../src/map/view';
import { valueTexts, type Choice, type Group } from '../../src/names/filter';
import it from '../../src/texts/it.json' with { type: 'json' };
import { contrast } from '../unit/colour-distance';
import { form, opener, openNames, withoutMap, word } from './filter-forms';
import { tabTo } from './keyboard';
import { expect, expectMap, patience, photograph, pixelsOf, withoutTransitions } from './map';
import { followFrames, paintGround, redOf, settle, spotsOf, surface, type ScreenPoint } from './map-alone';

test.describe.configure({ timeout: 4 * patience });
test.use({ contextOptions: { reducedMotion: 'reduce' }, actionTimeout: patience });

const texts = it.names;
const labels = valueTexts(it);

const eight = ['plant', 'animal', 'landform', 'person', 'rock_or_soil', 'event_or_legend', 'unknown', 'building_or_settlement'];
const ninth = 'time_or_age';

/** Names made up for these tests, so that no release of the dataset changes what they see. */
const names: Record<Group, string[]>[] = [
  ...[['plant'], ['animal'], ['animal', 'plant']].flatMap((themes) =>
    ['mountain', 'water'].flatMap((kind) => [['latin'], ['not_known']].map((languages) => ({ themes, kinds: [kind], languages }))),
  ),
  ...[...eight.slice(2), ninth].flatMap((theme, at, others) => [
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
  const { view, picture } = width <= 860 ? starts.small : starts.wide;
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

interface Opened extends Partial<Choice> {
  /** The number of the open name. */
  name?: number;
}

/** Opens the page with the made-up names, and a choice in the address. */
async function openPage(page: Page, how: 'buttons' | 'sentence', { name, ...chosen }: Opened) {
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
  if (name !== undefined) parts.push(['nom', places[name]!.id]);
  await openNames(page, `#${new URLSearchParams(parts)}`);
  await form(page, how).press('Space');
  await expect(form(page, how)).toBeChecked();
}

async function open(...options: Parameters<typeof openPage>) {
  await openPage(...options);
  await expectMap(options[0]);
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

/** Opens the panel, or the list of this word, and returns what opened it. */
async function openValues(page: Page, how: 'buttons' | 'sentence', text: string) {
  const button = how === 'buttons' ? opener(page) : word(page, text);
  await button.press('Enter');
  return button;
}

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
    const { view, picture } = width <= 860 ? starts.small : starts.wide;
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

test('eight themes have eight colours, the same in the row, the panel, the sentence and on the map', async ({ page }) => {
  await open(page, 'buttons', { themes: eight });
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
  await form(page, 'sentence').press('Space');
  expect(await coloursIn(page, 'sentence', 'themes', eight, 8)).toEqual(colours);
  await expectPoints(page, { themes: eight }, 'themes', colours);
});

// With the panel open, a button stands in the row and in the panel.
const remove = (page: Page, theme: string) => buttons(page, 'themes', theme).first().press('Space');

test('a theme keeps its colour until it is removed', async ({ page }) => {
  await open(page, 'buttons', { themes: ['plant', 'animal', 'person'] });
  const before = await coloursIn(page, 'buttons', 'themes', ['plant', 'animal', 'person'], 3);

  await remove(page, 'plant');
  const { plant, ...left } = before;
  const themes = ['animal', 'person'];
  await expect.poll(() => new URL(page.url()).hash).toBe('#theme=animal&theme=person');
  expect(await coloursIn(page, 'buttons', 'themes', themes, 2)).toEqual(left);
  await expectPoints(page, { themes }, 'themes', left);

  // A new visit from this address gives the colours anew.
  await page.reload();
  await expectMap(page);
  const anew = await coloursIn(page, 'buttons', 'themes', themes, 2);
  expect(anew.animal).toBe(plant);
  await expectPoints(page, { themes }, 'themes', anew);
});

test('nine themes share one colour, and without one of them there are eight', async ({ page }) => {
  const nine = [...eight, ninth];
  await open(page, 'buttons', { themes: nine });
  await expectPoints(page, { themes: nine }, 'themes', await coloursIn(page, 'buttons', 'themes', nine, 1));

  await remove(page, 'plant');
  const themes = nine.slice(1);
  await expectPoints(page, { themes }, 'themes', await coloursIn(page, 'buttons', 'themes', themes, 8));
});

test('the kinds colour the points when no theme is chosen, or when a press asks for it', async ({ page }) => {
  const kinds = ['mountain', 'water'];
  const [theme, kind] = [colourBy(page, texts.themeLabel), colourBy(page, texts.kindLabel)];
  await open(page, 'buttons', { kinds });
  await expectPoints(page, { kinds }, 'kinds', await coloursIn(page, 'buttons', 'kinds', kinds, 2));

  // Without a new page, the kinds would go on giving the colours.
  await page.goto('about:blank');
  await open(page, 'buttons', { themes: ['plant'], kinds });
  await opener(page).click();
  await expect(theme).toBeChecked();
  await coloursIn(page, 'buttons', 'kinds', kinds, 1);
  await kind.click();
  await coloursIn(page, 'buttons', 'kinds', kinds, 2);
  await theme.click();
  await coloursIn(page, 'buttons', 'kinds', kinds, 1);

  await remove(page, 'plant');
  await expect(kind).toBeChecked();
  await expectPoints(page, { kinds }, 'kinds', await coloursIn(page, 'buttons', 'kinds', kinds, 2));
});

test('the related names have the colours of their values, and only without a value the red of the arcs', async ({ page }) => {
  // A landform, and a name each about plants, animals and a person.
  const [opened, plant, animal, person] = [12, 0, 4, 14];
  const family = [opened, plant, animal, person];
  const themes = ['plant', 'animal'];
  const { width, height } = page.viewportSize()!;
  const places = placesFor(width, height);
  const ids = family.map((at) => places[at]!.id);
  await page.route('**/data/families.json', (route) => route.fulfill({ json: [['word', ids]] }));
  await followFrames(page);
  await paintGround(page, '#fff');
  await open(page, 'buttons', { name: opened, themes });
  const colours = await coloursIn(page, 'buttons', 'themes', themes, 2);
  const plain = 'rgb(85, 85, 92)';
  const red = 'rgb(200, 16, 46)';
  const view = (name: 'explanation' | 'related') =>
    page.getByRole('button', { name: texts.card.views[name], exact: true });

  const look = async (shown: number[]) => {
    await settle(page);
    const picture = await photograph(page, 'canvas.map');
    return { picture, photo: await pixelsOf(picture), spots: await spotsOf(page, shown.map((at) => places[at]!)) };
  };
  /** Waits until each of these points has its colour, and arcs lead from the open name to the others, or none do. */
  const expectFamily = (wanted: Record<number, string>, arcs: boolean) =>
    expect(async () => {
      const shown = Object.keys(wanted).map(Number);
      const { picture, photo, spots } = await look(shown);
      // An arc ends in the middle of a point, and covers a part of it.
      const pixels = spots.map(([x, y], i) => {
        let count = 0;
        for (let dy = -8; dy <= 8; dy++) {
          for (let dx = -8; dx <= 8; dx++) {
            const isInside = Math.hypot(dx, dy) <= 8;
            if (isInside && near(rgbOf(wanted[shown[i]!]!), pixelAt(photo, [x + dx, y + dy]))) count++;
          }
        }
        return count;
      });
      expect(shown.filter((_, i) => pixels[i]! < 20), `points without their colour, ${pixels}`).toEqual([]);

      const { follow } = await redOf(picture);
      const isReached = follow(spots[shown.indexOf(opened)]!, 16);
      expect(shown.filter((at, i) => at !== opened && isReached(spots[i]!))).toEqual(arcs ? shown.filter((at) => at !== opened) : []);
    }).toPass({ timeout: patience });
  const own = { [opened]: plain, [plant]: colours.plant!, [animal]: colours.animal! };

  await expectFamily(own, false);
  await view('related').click();
  await expectFamily({ ...own, [person]: plain }, true);
  // Red would not tell a point from an arc over it.
  const others = [...names.keys()].filter((at) => at !== animal && names[at]!.themes.includes('animal') && !names[at]!.themes.includes('plant'));
  const full = rgbOf(colours.animal!);
  const { photo, spots } = await look(others);
  const seen = spots.map((spot) => pixelAt(photo, spot));
  // The camera has come closer, so a mountain may hide some.
  expect(seen.some((colour) => near(full.map((part) => 255 - 0.28 * (255 - part)), colour)), 'faded points').toBe(true);
  expect(seen.filter((colour) => near(full, colour)), 'points that are not faded').toEqual([]);

  expect(await coloursIn(page, 'buttons', 'themes', themes, 2)).toEqual(colours);
  if (width > 860) {
    await form(page, 'sentence').press('Space');
    expect(await coloursIn(page, 'sentence', 'themes', themes, 2)).toEqual(colours);
    await form(page, 'buttons').press('Space');
  }

  await page.getByRole('main').getByRole('button', { name: new RegExp(`^${it.themes.person.name}`) }).press('Space');
  const three = await coloursIn(page, 'buttons', 'themes', [...themes, 'person'], 3);
  expect(three).toMatchObject(colours);
  await expectFamily({ ...own, [person]: three.person! }, true);
  await view('explanation').click();
  await expectFamily({ ...own, [person]: three.person! }, false);
  expect(await coloursIn(page, 'buttons', 'themes', [...themes, 'person'], 3)).toEqual(three);

  await view('related').click();
  for (const theme of [...themes, 'person']) await remove(page, theme);
  await expectFamily(Object.fromEntries(family.map((at) => [at, red])), true);
  await view('explanation').click();
  await expectFamily(Object.fromEntries(family.map((at) => [at, plain])), false);
});

test('where the system sets the colours, the values keep theirs, and each switch shows its choice', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'it has no such setting');
  await page.emulateMedia({ forcedColors: 'active', colorScheme: 'dark' });
  await withoutMap(page);
  const themes = ['plant', 'animal'];
  await openPage(page, 'buttons', { name: 0, themes, kinds: ['water'] });
  const groundOf = (element: Locator) => element.evaluate((element) => getComputedStyle(element).backgroundColor);
  const expectMarked = async (side: Locator) =>
    expect(await groundOf(side.locator('..'))).not.toBe(await groundOf(side.locator('../..')));

  const colours = await coloursIn(page, 'buttons', 'themes', themes, 2);
  await expectMarked(form(page, 'buttons'));
  await opener(page).click();
  await expectMarked(colourBy(page, texts.themeLabel));
  // A chosen value of another group has no colour of its own, but differs from one that is not chosen.
  const kind = (pressed: boolean) =>
    page.getByRole('group', { name: texts.filter.headings.kinds, exact: true }).getByRole('button', { pressed }).first();
  expect(await groundOf(kind(true))).not.toBe(await groundOf(kind(false)));
  const view = (pressed: boolean) =>
    page.getByRole('group', { name: texts.card.views.label, exact: true }).getByRole('button', { pressed }).first();
  const looksOf = (element: Locator) =>
    element.evaluate((element) => [getComputedStyle(element).backgroundColor, getComputedStyle(element).color]);
  // The open view of the card looks as the chosen side of a switch does.
  expect(await looksOf(view(true))).toEqual(await looksOf(form(page, 'buttons').locator('..')));
  expect(await groundOf(view(false))).not.toBe(await groundOf(view(true)));

  await form(page, 'sentence').press('Space');
  for (const theme of themes) {
    // The browser says that the line has this colour also when it draws another one.
    const picture = await word(page, labels.themes[theme]!.inSentence).screenshot();
    const { data } = await pixelsOf(`data:image/png;base64,${picture.toString('base64')}`);
    let pixels = 0;
    for (let at = 0; at < data.length; at += 3) if (near(rgbOf(colours[theme]!), [...data.subarray(at, at + 3)])) pixels++;
    expect(pixels, `pixels in the colour of ${theme}`).toBeGreaterThan(50);
  }
});

test('a word under the mouse does not take the colour of another value', async ({ page }) => {
  await withoutMap(page);
  await openPage(page, 'sentence', { themes: ['plant', 'animal'] });
  const animal = word(page, labels.themes.animal!.inSentence);
  const look = () =>
    animal.evaluate((button) => {
      const { color, textDecorationColor, textDecorationThickness } = getComputedStyle(button);
      return { colours: [color, textDecorationColor], line: textDecorationThickness };
    });
  const before = await look();
  await animal.hover();
  await expect.poll(async () => (await look()).line).not.toBe(before.line);
  expect((await look()).colours).toEqual(before.colours);
});

test('the choice of what colours the points stays in sight beside the last value of a list, where there is room', async ({ page }) => {
  await withoutMap(page);
  const last = words.themes.at(-1)!;
  await openPage(page, 'sentence', { themes: [last] });
  await openValues(page, 'sentence', labels.themes[last]!.inSentence);
  const list = page.getByRole('listbox');
  const option = list.getByRole('option', { selected: true });
  const side = colourBy(page, texts.themeLabel);
  await expect(option).toBeInViewport({ ratio: 0.9 });
  await expect(side).toBeInViewport({ ratio: 0.9 });
  const other = colourBy(page, texts.kindLabel);
  await other.click();
  await expect(other).toBeChecked();
  await expect(list).toBeVisible();

  // A phone on its side leaves the room to the values.
  await page.setViewportSize({ width: 844, height: 390 });
  await list.press('ArrowUp');
  await list.press('ArrowDown');
  await expect(option).toBeInViewport({ ratio: 0.9 });
  await expect(side).not.toBeInViewport();
});

for (const how of ['buttons', 'sentence'] as const) {
  test(`${how}: by keyboard the kind of place or the language colours the points`, async ({ page }) => {
    const choice = { themes: ['plant', 'animal'], kinds: ['mountain', 'water'], languages: ['latin', 'not_known'] };
    const expectColoured = async (group: Group) => {
      const colours = await coloursIn(page, how, group, choice[group], 2);
      await expectPoints(page, choice, group, colours);
      for (const other of (['themes', 'kinds', 'languages'] as const).filter((other) => other !== group)) {
        const plain = await coloursIn(page, how, other, choice[other], 1);
        // Grey would say that these values colour the points, and that there are too many of them.
        expect([...Object.values(colours).map(hexOf), grey]).not.toContain(hexOf(Object.values(plain)[0]!));
      }
    };
    await open(page, how, choice);
    await expectColoured('themes');

    const [theme, kind, language] = [texts.themeLabel, texts.kindLabel, texts.languageLabel].map((name) =>
      colourBy(page, name),
    );
    const opened = await openValues(page, how, labels.themes.plant!.inSentence);
    await expect(theme!).toBeChecked();
    // The list of a word has the focus, stands behind the choice, and closes when the focus leaves the sentence.
    await tabTo(page, theme!, how === 'sentence');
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
    await expect(opened).toBeFocused();
  });
}
