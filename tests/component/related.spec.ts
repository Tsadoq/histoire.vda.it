import { readFileSync } from 'node:fs';
import { AxeBuilder } from '@axe-core/playwright';
import { test, type Locator, type Page } from '@playwright/test';
import { languages, type Language } from '../../src/languages';
import it from '../../src/texts/it.json' with { type: 'json' };
import type { Place } from '../../src/map/surface';
import { counted } from '../../src/number';
import { form, opener, sentence, themeList, word } from './filter-forms';
import { tabTo } from './keyboard';
import {
  address,
  canvasOf,
  differentPixels,
  expect,
  expectMap,
  holdMap,
  patience,
  photograph,
  pixelsOf,
  withoutTransitions,
} from './map';
import { followFrames, lose, matrixOf, paintGround, redOf, restore, settle, spotsOf, type ScreenPoint } from './map-alone';
import { goTo, names, openerOf, openName, panelOf, rowAt, texts } from './name-list';

test.describe.configure({ timeout: 4 * patience });
// The camera then takes its new place at once.
test.use({ contextOptions: { reducedMotion: 'reduce' }, actionTimeout: patience });

const { card: words, related, notOnMap, tryAgain, map: mapWords } = it.names;

const families: [string, string[]][] = JSON.parse(
  readFileSync(new URL('../../public/data/families.json', import.meta.url), 'utf8'),
);

const rows = new Map(names.id.map((id, row) => [id, row]));
const rowOf = (id: string) => rows.get(id) ?? -1;
const nameOf = (id: string) => names.name[rowOf(id)]!;
function placeOf(id: string): Place | undefined {
  const row = rowOf(id);
  return names.x[row] === null ? undefined : { x: names.x[row]!, y: names.y[row]! };
}
const placed = (ids: string[]) => ids.filter(placeOf);
const unplaced = (ids: string[]) => ids.filter((id) => !placeOf(id));

const wayTo = ({ x, y }: Place, id: string) => Math.hypot(placeOf(id)!.x - x, placeOf(id)!.y - y);
const wayBetween = (one: string, other: string) => wayTo(placeOf(one)!, other);

// What the card should list, worked out from the files, because each release of the dataset changes them.
const groupsOf = (id: string) => families.filter(([, ids]) => ids.includes(id));
/** The others of all groups of a name: by their distance, then those that are on no map. */
function relativesOf(id: string) {
  const all = new Set(groupsOf(id).flatMap(([, ids]) => ids));
  const others = names.id.filter((other) => all.has(other) && other !== id);
  const near = placed(others);
  if (placeOf(id)) near.sort((one, other) => wayBetween(id, one) - wayBetween(id, other));
  return [...near, ...unplaced(others)];
}
const themesOf = (id: string) =>
  names.themes[rowOf(id)]!.map((theme) => names.words.themes[theme]!).filter((theme) => !['unknown', 'other'].includes(theme));
const shareTheme = (one: string, other: string) => themesOf(one).some((theme) => themesOf(other).includes(theme));
const shareCommune = (one: string, other: string) =>
  names.communes[rowOf(one)]!.some((commune) => names.communes[rowOf(other)]!.includes(commune));
const nearestOfThemeOf = (id: string) =>
  placed(names.id)
    .filter((other) => other !== id && shareTheme(id, other))
    .sort((one, other) => wayBetween(id, one) - wayBetween(id, other))
    .slice(0, 6);
const alone = (() => {
  const grouped = new Set(families.flatMap(([, ids]) => ids));
  return names.id.filter((id) => !grouped.has(id));
})();

/** Mont Clapier, as long as it has enough relatives on the map; else the first name that has. */
const montClapier = ['vda-01131', ...names.id].find((id) => rowOf(id) >= 0 && placeOf(id) && placed(relativesOf(id)).length > 2)!;
const itsRelatives = relativesOf(montClapier);

const aiguilleBlanche = 'vda-00006';
/** A group with names on the map and others on none: that of Aiguille Blanche de Peuterey, as long as it is one. */
const mixedGroup = [...families]
  .sort(([, one], [, other]) => +other.includes(aiguilleBlanche) - +one.includes(aiguilleBlanche))
  .map(([, ids]) => ids)
  .find((ids) => placed(ids).length > 2 && unplaced(ids).length > 0 && ids.every((id) => groupsOf(id).length === 1))!;

type Corners = [x: number, y: number][];
/** The names closest to these places. They stand for a group that reaches as far, whatever a release has. */
const namesNear = (corners: Corners) =>
  corners.map(([x, y]) => placed(names.id).reduce((one, other) => (wayTo({ x, y }, other) < wayTo({ x, y }, one) ? other : one)));

const cardOf = (page: Page, id: string) =>
  page.getByRole('main').getByRole('region', { name: nameOf(id), exact: true });
const viewsOf = (card: Locator, language: Language = 'it') =>
  card.getByRole('group', { name: texts[language].names.card.views.label, exact: true });
const viewOf = (card: Locator, view: 'explanation' | 'related' | 'cut', language: Language = 'it') =>
  viewsOf(card, language).getByRole('button', { name: texts[language].names.card.views[view], exact: true });
/** The names that the card lists. */
const listedIn = (card: Locator) => card.locator('.related-names').getByRole('listitem');

const count = (number: number, language: Language = 'it') => counted(language, texts[language].names.related.count, number);

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Exactly these names in this order; those without a position say so. */
async function expectListed(card: Locator, ids: string[], language: Language = 'it') {
  const note = escaped(texts[language].names.notOnMap);
  await expect(listedIn(card)).toHaveText(
    ids.map((id) => new RegExp(`^${escaped(nameOf(id))}${placeOf(id) ? '' : `\\P{L}*${note}\\P{L}*`}$`, 'u')),
  );
}

async function press(page: Page, target: Locator) {
  await expect(target).toBeVisible();
  await tabTo(page, target);
  await page.keyboard.press('Enter');
}

/** Opens a name by its link, on a white map without the river. */
async function open(page: Page, id: string, { filter = '', group }: { filter?: string; group?: string[] } = {}) {
  if (group) await page.route('**/data/families.json', (route) => route.fulfill({ json: [['word', group]] }));
  await withoutTransitions(page);
  await followFrames(page);
  await paintGround(page, '#fff');
  await page.goto(`/it/noms-et-origines/#nom=${id}${filter}`);
  await expectMap(page);
  const card = cardOf(page, id);
  await expect(card).toBeVisible();
  await settle(page);
  return card;
}

/** Opens a card where the map does not matter. */
async function openWithoutMap(page: Page, id: string, language: Language = 'it') {
  // Never answered: the map then neither starts nor says that it failed.
  await page.route('**/data/heights.bin', () => {});
  await page.goto(`/${language}/noms-et-origines/#nom=${id}`);
  const card = cardOf(page, id);
  await expect(card).toBeVisible();
  return card;
}

const photo = (page: Page) => photograph(page, 'canvas.map');

/** How dark a photo is at each of these spots, from 0 for white to 255. */
async function darknessAt(picture: string, spots: ScreenPoint[]) {
  const { data, width, height } = await pixelsOf(picture);
  return spots.map(([across, down]) => {
    let darkest = 0;
    for (let y = Math.round(down) - 1; y <= Math.round(down) + 1; y++) {
      for (let x = Math.round(across) - 1; x <= Math.round(across) + 1; x++) {
        if (x < 0 || y < 0 || x >= width || y >= height) continue;
        const at = (y * width + x) * 3;
        darkest = Math.max(darkest, 255 - Math.min(data[at]!, data[at + 1]!, data[at + 2]!));
      }
    }
    return darkest;
  });
}

/**
 * How many pixels right around each of these spots have the red of the arcs, or the grey of names without a chosen
 * value. A red point has 40 or more, an arc alone up to about 20. The arcs hide from `darknessAt` whether there is a point.
 */
async function pixelsAround(page: Page, ids: string[], colour: 'red' | 'grey') {
  await settle(page);
  const { data, width } = await pixelsOf(await photo(page));
  const spots = await spotsOf(page, ids.map((id) => placeOf(id)!));
  return spots.map(([x, y]) => {
    let count = 0;
    for (let row = Math.floor(y) - 6; row <= y + 6; row++) {
      for (let column = Math.floor(x) - 6; column <= x + 6; column++) {
        if (Math.hypot(column + 0.5 - x, row + 0.5 - y) >= 6) continue;
        const [red, green, blue] = data.subarray((row * width + column) * 3) as unknown as [number, number, number];
        if (colour === 'red' ? red - green > 80 : Math.max(Math.abs(red - 85), Math.abs(green - 85), Math.abs(blue - 92)) < 7) count++;
      }
    }
    return count;
  });
}

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;

/** Waits until all these names are on the free part of the map, under nothing that the page lays over it. */
async function expectInView(page: Page, ids: string[], room = 0) {
  await expect(async () => {
    await settle(page);
    const { x, y } = (await canvasOf(page).boundingBox())!;
    const spots = await spotsOf(page, ids.map((id) => placeOf(id)!));
    const isFree = await canvasOf(page).evaluate(
      (canvas, [points, room]) =>
        points.map(([right, down]) =>
          [[0, 0], [-room, 0], [room, 0], [0, -room], [0, room]].every(
            ([dx, dy]) => document.elementFromPoint(right + dx!, down + dy!) === canvas,
          ),
        ),
      [spots.map(([right, down]) => [x + right, y + down] as const), room] as const,
    );
    const hidden = ids.filter((_, at) => !isFree[at]);
    expect(hidden.map(nameOf), 'names out of view').toEqual([]);
  }).toPass({ timeout: patience });
}

/** Which of the names an arc from the open name leads to. An arc ends at the edge of a point or in its middle. */
async function joinedTo(page: Page, id: string, others: string[]) {
  await settle(page);
  const { follow } = await redOf(await photo(page));
  const [start, ...ends] = await spotsOf(page, [id, ...others].map((each) => placeOf(each)!));
  const isReached = follow(start!, 16);
  return others.filter((_, at) => isReached(ends[at]!));
}

/** Fails if an arc leads from the first of these names to another. */
async function expectNoArcs(page: Page, [first, ...others]: string[]) {
  const [start, ...spots] = (await spotsOf(page, [first!, ...others].map((id) => placeOf(id)!))) as [ScreenPoint, ...ScreenPoint[]];
  // The points of closer ones can touch, and look joined.
  const apart = others.filter((_, at) => Math.hypot(spots[at]![0] - start[0], spots[at]![1] - start[1]) > 50);
  expect(await joinedTo(page, first!, apart), `arcs from ${nameOf(first!)}`).toEqual([]);
  return apart.length;
}

test('the card offers the two views that there are, and opens with the explanation', async ({ page }) => {
  const card = await openWithoutMap(page, montClapier);
  await expect(viewsOf(card).getByRole('button')).toHaveText([words.views.explanation, words.views.related]);
  await expect(viewOf(card, 'explanation')).toHaveAttribute('aria-pressed', 'true');
  await expect(viewOf(card, 'related')).toHaveAttribute('aria-pressed', 'false');
  await expect(listedIn(card)).toHaveCount(0);
  await expect(card.locator('dl')).toBeVisible();

  await press(page, viewOf(card, 'related'));
  await expect(viewOf(card, 'related')).toHaveAttribute('aria-pressed', 'true');
  await expect(viewOf(card, 'explanation')).toHaveAttribute('aria-pressed', 'false');
  await expect(listedIn(card)).toHaveCount(itsRelatives.length);
  await expect(card.locator('dl')).toBeHidden();
  // A screen reader says by itself how many there are, and not all their names.
  const spoken = card.locator('[aria-live]');
  await expect(spoken.filter({ hasText: count(itsRelatives.length) })).toHaveCount(1);
  await expect(spoken.filter({ has: page.getByRole('listitem') })).toHaveCount(0);

  await press(page, viewOf(card, 'explanation'));
  await expect(viewOf(card, 'explanation')).toHaveAttribute('aria-pressed', 'true');
  await expect(listedIn(card)).toHaveCount(0);
  await expect(card.locator('dl')).toBeVisible();
});

for (const { what, filter, colour, least } of [
  { what: 'in red without a filter', filter: '', colour: 'red', least: 30 },
  {
    what: 'in grey with a filter that leaves them out',
    filter: `&theme=${names.words.themes.find(
      (theme) => !['unknown', 'other'].includes(theme) && ![montClapier, ...itsRelatives].some((id) => themesOf(id).includes(theme)),
    )}`,
    colour: 'grey',
    // The arc covers a part.
    least: 20,
  },
] as const) {
  test(`the names from the same word light up ${what}, joined by arcs, all in view`, async ({ page }) => {
    expect(filter, 'a theme that none of them has').not.toContain('undefined');
    const card = await open(page, montClapier, { filter });
    await press(page, viewOf(card, 'related'));

    await expect(card.getByText(count(itsRelatives.length), { exact: true })).toBeVisible();
    await expectListed(card, itsRelatives);

    const onMap = placed(itsRelatives);
    await expectInView(page, [montClapier, ...onMap]);
    await expect.poll(() => joinedTo(page, montClapier, onMap)).toEqual(onMap);
    for (const pixels of await pixelsAround(page, [montClapier, ...onMap], colour)) expect(pixels).toBeGreaterThan(least);
  });
}

test('related names opened before the map is there light up once it is', async ({ page }) => {
  const release = await holdMap(page);
  await withoutTransitions(page);
  await followFrames(page);
  await paintGround(page, '#fff');
  await page.goto(`${address}#nom=${montClapier}`);
  const card = cardOf(page, montClapier);
  await viewOf(card, 'related').click();
  await expectListed(card, itsRelatives);
  release();
  await expectMap(page);

  const onMap = placed(itsRelatives);
  await expectInView(page, [montClapier, ...onMap], 12);
  await expect.poll(() => joinedTo(page, montClapier, onMap)).toEqual(onMap);
});

/** Opens the related names of the first of a group, and waits until the whole group is on the free part of the map. */
async function expectGroupInView(
  page: Page,
  ids: string[],
  { group, room, withList }: { group?: string[]; room?: number; withList?: boolean } = {},
) {
  const id = placed(ids)[0]!;
  const card = await open(page, id, { group });
  if (withList) await openerOf(page).click();
  await viewOf(card, 'related').click();
  await expect(listedIn(card)).toHaveCount(group ? group.length - 1 : relativesOf(id).length);
  await expectInView(page, placed(ids), room);
  return card;
}

const largest = [...families].sort(([, one], [, other]) => other.length - one.length);
for (const [at, nth] of ['largest', 'second', 'third', 'fourth', 'fifth', 'sixth'].entries()) {
  test(`all of the ${at ? `${nth} largest` : nth} group are in view`, async ({ page }) => {
    // All groups of its first name, because that is what the card shows.
    const [, ids] = largest[at]!;
    const first = placed(ids)[0]!;
    await expectGroupInView(page, [first, ...relativesOf(first)]);
  });
}

// Wide, and so far south that a phone shows them only above the middle of the map, where the card leaves room.
test('a group that reaches from the western border to Valtournenche and far south is in view', async ({ page }) => {
  test.skip(page.viewportSize()!.width > 860, 'the larger groups below stand for these');
  const group = namesNear([[11, 316], [794, 44], [769, 23], [273, 518]]);
  await expectGroupInView(page, group, { group });
});

test('on a phone on its side a group at the eastern border is in view beside the card', async ({ page }) => {
  test.skip(page.viewportSize()!.width > 860, 'sets a size of phones');
  await page.setViewportSize({ width: 844, height: 390 });
  const group = namesNear([[999, 336], [967, 343], [850, 200], [700, 300], [900, 480]]);
  await expectGroupInView(page, group, { group });
});

/** Outlines of groups that hardly fit beside a card. */
const outlines: Record<'widest' | 'northern' | 'southern', Corners> = {
  widest: [[65, 254], [232, 139], [579, 149], [770, 234], [940, 478], [290, 549], [189, 488], [90, 333]],
  northern: [[40, 222], [686, 48], [941, 68], [821, 392], [639, 516], [242, 526]],
  southern: [[146, 278], [328, 192], [450, 178], [830, 201], [838, 203], [954, 462]],
};

/** A group with this outline, and with so many names in its middle that they fill the card. */
function largeGroup(corners: Corners) {
  const [x, y] = [0, 1].map((axis) => corners.reduce((sum, corner) => sum + corner[axis]!, 0) / corners.length) as [number, number];
  const inMiddle = placed(names.id).sort((one, other) => wayTo({ x, y }, one) - wayTo({ x, y }, other)).slice(0, 60);
  return [...new Set([...namesNear(corners), ...inMiddle])];
}

/** Fails unless the card is as high as it gets, which it is once its content has to scroll. */
const expectFullHeight = (card: Locator) =>
  expect
    .poll(() =>
      card.evaluate((element) =>
        [element, ...element.querySelectorAll('*')].some(({ scrollHeight, clientHeight }) => clientHeight && scrollHeight > clientHeight + 40),
      ),
    )
    .toBe(true);

/** Where the place that the camera looks at stands in the window. */
async function placeLookedAt(page: Page): Promise<ScreenPoint> {
  const { x, y, width, height } = (await canvasOf(page).boundingBox())!;
  const matrix = await matrixOf(page);
  const row = (r: number) => [0, 1, 2].map((column) => matrix[column * 4 + r]!);
  // The fourth row holds the direction in which the camera looks.
  const along = (r: number) => row(r).reduce((sum, value, axis) => sum + value * row(3)[axis]!, 0);
  return [x + ((along(0) + 1) / 2) * width, y + ((1 - along(1)) / 2) * height];
}

for (const [what, corners] of [
  ['from Mont Blanc to Gressoney', outlines.widest],
  ['that reaches the northern border', outlines.northern],
  ['across the middle', outlines.southern],
] as const) {
  test(`on a wide screen a large group ${what} is in view beside a card of full height`, async ({ page }) => {
    test.skip(page.viewportSize()!.width <= 860, 'the card lies below the map there');
    const group = largeGroup(corners);
    const card = await expectGroupInView(page, group, { group });
    await expectFullHeight(card);

    const canvas = (await canvasOf(page).boundingBox())!;
    const free = (await card.boundingBox())!.x - canvas.x;
    const [x] = await placeLookedAt(page);
    // In the middle of what the card leaves free.
    expect(Math.abs(x - canvas.x - free / 2)).toBeLessThan(free / 8);
  });
}

for (const [width, height] of [[844, 390], [1180, 820], [1024, 768], [900, 700]] as const) {
  test(`on a phone or tablet on its side, ${width}x${height}, a large group is in view with some room around it`, async ({ page }) => {
    test.skip(page.viewportSize()!.width > 860 !== width > 860, 'sets a size of the other kind');
    await page.setViewportSize({ width, height });
    const group = largeGroup(outlines.widest);
    const card = await expectGroupInView(page, group, { group, room: 12 });
    await expectFullHeight(card);
  });
}

test('in a wide and low window a large group lies below the buttons of the filter', async ({ page }) => {
  test.skip(page.viewportSize()!.width <= 860, 'sets the size of a wide window');
  await page.setViewportSize({ width: 1700, height: 500 });
  const group = largeGroup(outlines.northern);
  await expectGroupInView(page, group, { group });
});

test('on a wide screen a large group lies between the list of names and the card', async ({ page }) => {
  test.skip(page.viewportSize()!.width <= 860, 'the list lies over the card there');
  const first = placed(largest[1]![1])[0]!;
  await expectGroupInView(page, [first, ...relativesOf(first)], { withList: true });
  await expect(panelOf(page)).toBeVisible();
});

test('on a phone the related names show once the list of names is closed, and above it after the phone is turned', async ({ page }) => {
  test.skip(page.viewportSize()!.width > 860, 'sets sizes of phones');
  await page.setViewportSize({ width: 844, height: 390 });
  const card = await open(page, montClapier);
  const all = [montClapier, ...placed(itsRelatives)];
  // The list and the card leave nothing of the map free.
  await openerOf(page).click();
  await viewOf(card, 'related').click();
  await expectListed(card, itsRelatives);
  await settle(page);
  await page.keyboard.press('Escape');
  await expect(panelOf(page)).toHaveCount(0);
  await expectInView(page, all, 12);

  await openerOf(page).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(panelOf(page)).toBeVisible();
  await expectInView(page, all, 12);
});

test('a phone or tablet that is turned shows the related names again', async ({ page }) => {
  const isPhone = page.viewportSize()!.width <= 860;
  const [short, long] = isPhone ? [390, 844] : [820, 1180];
  await page.setViewportSize({ width: short, height: long });
  const card = await open(page, montClapier);
  await viewOf(card, 'related').click();
  const all = [montClapier, ...placed(itsRelatives)];
  await expectInView(page, all, 12);
  for (const [width, height] of [[long, short], [short, long]] as const) {
    await page.setViewportSize({ width, height });
    await expect.poll(async () => (await canvasOf(page).boundingBox())!.width).toBe(width);
    await expectInView(page, all, 12);
    await expect.poll(() => joinedTo(page, montClapier, all.slice(1))).toEqual(all.slice(1));
  }
});

test('after the related names a window of another size, or another name, leaves the visitors where they moved the map', async ({ page }) => {
  const card = await open(page, montClapier);
  await viewOf(card, 'related').click();
  const ends = [montClapier, placed(itsRelatives).at(-1)!];
  await expectInView(page, ends);
  await viewOf(card, 'explanation').click();
  for (let at = 0; at < 3; at++) {
    await page.getByRole('button', { name: mapWords.closer, exact: true }).click();
    await settle(page);
  }
  const wayBetween = async () => {
    await settle(page);
    const [[x, y], [toX, toY]] = (await spotsOf(page, ends.map((id) => placeOf(id)!))) as [ScreenPoint, ScreenPoint];
    return Math.hypot(toX - x, toY - y);
  };
  const before = await wayBetween();

  const { width, height } = page.viewportSize()!;
  await page.setViewportSize({ width, height: height - 40 });
  await expect.poll(async () => (await canvasOf(page).boundingBox())!.height).toBeLessThan(height - 30);
  expect((await wayBetween()) / before).toBeGreaterThan(0.8);

  const moved = await matrixOf(page);
  const another = placed(names.id).find((id) => ![montClapier, ...itsRelatives].includes(id))!;
  await goTo(page, `nom=${another}`);
  await expect(viewOf(cardOf(page, another), 'explanation')).toHaveAttribute('aria-pressed', 'true');
  await settle(page);
  expect(await matrixOf(page), 'with another name').toEqual(moved);
});

test('when the browser drops the map and gives it back, the visitors are still where they were', async ({ page }) => {
  const card = await open(page, montClapier);
  await viewOf(card, 'related').click();
  await expectInView(page, [montClapier, ...placed(itsRelatives)]);
  const flown = await photo(page);
  await page.getByRole('button', { name: mapWords.closer, exact: true }).click();
  await settle(page);
  const before = await photo(page);
  expect(await differentPixels(flown, before)).toBeGreaterThan(1000);

  await lose(page);
  await restore(page);
  await expectMap(page);
  await settle(page);
  // With the arcs and the points as they were.
  expect(await differentPixels(before, await photo(page))).toBe(0);
  await expectListed(card, itsRelatives);
});

const inAllGroups = '&theme=animal&kind=mountain&language=latin';

test('the related names stay in view when the filter changes its form or its values, or a panel opens', async ({ page }) => {
  test.skip(page.viewportSize()!.width <= 860, 'a panel covers a phone, and the sentence hides there');
  const card = await open(page, montClapier, { filter: inAllGroups });
  await viewOf(card, 'related').click();
  const all = [montClapier, ...placed(itsRelatives)];
  await expectInView(page, all, 12);

  for (const width of [1440, 900]) {
    await page.setViewportSize({ width, height: 700 });
    await expectInView(page, all, 12);
    await form(page, 'sentence').click();
    await expect(sentence(page)).toBeVisible();
    await expectInView(page, all, 12);
    await form(page, 'buttons').click();
    await expectInView(page, all, 12);
  }

  // In a narrower window a panel and the card leave no room between them.
  await page.setViewportSize({ width: 1440, height: 700 });
  await openerOf(page).click();
  await expect(panelOf(page)).toBeVisible();
  await expectInView(page, all, 12);
  await page.keyboard.press('Escape');
  await opener(page).click();
  await expect(page.getByRole('dialog', { name: it.names.filter.title, exact: true })).toBeVisible();
  await expectInView(page, all, 12);
});

for (const [view, what] of [['related', 'related names their'], ['cut', 'cut its']] as const) {
  test(`a panel that closes gives the ${what} room again, but leaves the map where the visitor moved it`, async ({ page }) => {
    test.skip(page.viewportSize()!.width <= 860, 'a panel covers a phone');
    const card = await open(page, montClapier);
    await viewOf(card, view).click();
    if (view === 'related') await expectListed(card, itsRelatives);
    else await expect(card.getByRole('slider')).toBeVisible();
    const settled = async () => {
      await settle(page);
      return matrixOf(page);
    };
    const alone = await settled();

    await openerOf(page).click();
    await expect(panelOf(page)).toBeVisible();
    await expect.poll(settled).not.toEqual(alone);
    await page.keyboard.press('Escape');
    await expect.poll(settled).toEqual(alone);

    await openerOf(page).click();
    await expect.poll(settled).not.toEqual(alone);
    const beside = await settled();
    await page.getByRole('button', { name: mapWords.closer, exact: true }).click();
    await expect.poll(settled).not.toEqual(beside);
    const moved = await settled();
    await page.keyboard.press('Escape');
    await expect(panelOf(page)).toHaveCount(0);
    expect(await settled()).toEqual(moved);
  });
}

test('a filter value that covers none of the related names leaves the map where the visitor moved it', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const card = await open(page, montClapier, { filter: '&theme=animal' });
  await viewOf(card, 'related').click();
  await expectListed(card, itsRelatives);
  await settle(page);
  await page.getByRole('button', { name: mapWords.closer, exact: true }).click();
  await settle(page);
  const before = await matrixOf(page);

  const plant = page.getByRole('main').getByRole('button', { name: new RegExp(`^${it.themes.plant.name}`) });
  await plant.click();
  await expect(plant).toHaveAttribute('aria-pressed', 'true');
  await settle(page);
  expect(await matrixOf(page)).toEqual(before);
});

for (const view of ['related', 'cut'] as const) {
  test(`a list that leaves no room beside the card leaves the map where the visitor moved it (${view})`, async ({ page }) => {
    test.skip(page.viewportSize()!.width > 860, 'one size of each browser is enough');
    await page.setViewportSize({ width: 844, height: 390 });
    const card = await open(page, montClapier);
    await viewOf(card, view).click();
    await expect(card).toHaveAttribute('data-view', view);
    await settle(page);
    const before = await matrixOf(page);
    await page.getByRole('button', { name: mapWords.closer, exact: true }).click();
    await settle(page);
    const moved = await matrixOf(page);
    expect(moved).not.toEqual(before);

    await openerOf(page).click();
    await expect(panelOf(page)).toBeVisible();
    await settle(page);
    expect(await matrixOf(page), 'with the list').toEqual(moved);
    await page.keyboard.press('Escape');
    await expect(panelOf(page)).toHaveCount(0);
    await settle(page);
    expect(await matrixOf(page), 'without the list').toEqual(moved);
  });
}

for (const [width, height] of [[320, 568], [360, 640], [390, 844]] as const) {
  test(`at ${width}x${height} the related names take the place of the filter as a sentence`, async ({ page }) => {
    test.skip(page.viewportSize()!.width > 860, 'sets a size of phones');
    await page.setViewportSize({ width, height });
    const card = await open(page, montClapier, { filter: inAllGroups });
    // The other form stays.
    await viewOf(card, 'related').click();
    await expect(opener(page)).toBeVisible();
    await viewOf(card, 'explanation').click();

    await form(page, 'sentence').check();
    const before = await sentence(page).innerText();
    const { y, height: high } = (await sentence(page).boundingBox())!;
    await word(page, it.themes.animal.inSentence).click();
    await expect(themeList(page)).toBeVisible();

    await press(page, viewOf(card, 'related'));
    await expectListed(card, itsRelatives);
    await expect(themeList(page)).toHaveCount(0);
    await expect(sentence(page)).toBeHidden();
    // A photo of the map would take the focus away.
    expect(await card.evaluate((element) => element.contains(document.activeElement))).toBe(true);
    const onMap = placed(itsRelatives);
    await expectInView(page, [montClapier, ...onMap], 12);
    await expect.poll(() => joinedTo(page, montClapier, onMap)).toEqual(onMap);
    const tops = (await spotsOf(page, onMap.map((id) => placeOf(id)!))).map(([, down]) => down);
    expect((await canvasOf(page).boundingBox())!.y + Math.min(...tops), 'the highest name').toBeLessThan(y + high);

    await viewOf(card, 'explanation').click();
    await expect(sentence(page)).toBeVisible();
    await expect(themeList(page)).toHaveCount(0);
    expect(await sentence(page).innerText()).toBe(before);
  });
}

test('a word whose list hides with the sentence leaves the focus to the card', async ({ page }) => {
  test.skip(page.viewportSize()!.width > 860, 'the sentence stays there');
  const card = await open(page, montClapier, { filter: inAllGroups });
  await form(page, 'sentence').click();
  await word(page, it.themes.animal.inSentence).click();
  await expect(themeList(page)).toBeFocused();
  // Voice control and screen readers press a button without a pointer, and do not move the focus to it.
  await viewOf(card, 'related').evaluate((button: HTMLElement) => button.click());
  await expectListed(card, itsRelatives);
  await expect.poll(() => card.evaluate((element) => element.contains(document.activeElement)), 'focus in the card').toBe(true);

  await viewOf(card, 'explanation').click();
  await expect(sentence(page)).toBeVisible();
  await expect(themeList(page)).toHaveCount(0);
});

test('the list of names leaves the related names as they are, until another name is chosen in it', async ({ page }) => {
  const card = await open(page, montClapier);
  const wholeValley = await matrixOf(page);
  await viewOf(card, 'related').click();
  const onMap = placed(itsRelatives);
  await expectInView(page, [montClapier, ...onMap]);
  const before = await photo(page);

  await openerOf(page).click();
  await expect(panelOf(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panelOf(page)).toHaveCount(0);
  await expect(viewOf(card, 'related')).toHaveAttribute('aria-pressed', 'true');
  await expectListed(card, itsRelatives);
  await settle(page);
  expect(await differentPixels(before, await photo(page))).toBe(0);

  await openerOf(page).click();
  await rowAt(page, 1).click();
  await expect.poll(() => openName(page)).not.toBe(montClapier);
  const next = cardOf(page, openName(page)!);
  await expect(viewOf(next, 'explanation')).toHaveAttribute('aria-pressed', 'true');
  await expect(listedIn(next)).toHaveCount(0);
  await expect.poll(async () => (await redOf(await photo(page))).pixels.length, 'red pixels').toBe(0);
  const expectWholeValley = () =>
    expect(async () => {
      await settle(page);
      expect(await matrixOf(page)).toEqual(wholeValley);
    }).toPass({ timeout: patience });
  // Not the ground around the name before.
  await expectWholeValley();

  await page.goBack();
  await expectInView(page, [montClapier, ...onMap]);
  await page.goForward();
  await expect(next).toBeVisible();
  await expectWholeValley();
});

test('the river leaves the red to the names while a filter value is chosen or the related names are open', async ({ page }) => {
  await withoutTransitions(page);
  await followFrames(page);
  await page.goto(address);
  await expectMap(page);
  const expectRiver = (colour: 'red' | 'grey-blue', what: string) =>
    expect(async () => {
      await settle(page);
      const { data } = await pixelsOf(await photo(page));
      const count = (wanted: number[]) => {
        let pixels = 0;
        for (let at = 0; at < data.length; at += 3) if (wanted.every((shade, i) => Math.abs(shade - data[at + i]!) < 3)) pixels++;
        return pixels;
      };
      const [red, grey] = [count([200, 16, 46]), count([158, 163, 173])];
      const [river, other] = colour === 'red' ? [red, grey] : [grey, red];
      expect(river, `${colour} pixels ${what}`).toBeGreaterThan(20);
      // Beside the grey-blue river, points and arcs can be red.
      if (colour === 'red') expect(other, `pixels of the other colour ${what}`).toBeLessThan(5);
    }).toPass({ timeout: patience });
  const value = (theme: 'animal' | 'plant') =>
    page.getByRole('main').getByRole('button', { name: new RegExp(`^${it.themes[theme].name}`) });

  await expectRiver('red', 'at first');
  await value('animal').click();
  await expectRiver('grey-blue', 'with a value');
  await value('plant').click();
  await value('animal').click();
  await expect(value('animal')).toHaveAttribute('aria-pressed', 'false');
  await expectRiver('grey-blue', 'with one of two values left');
  await value('plant').click();
  await expectRiver('red', 'without a value');

  await goTo(page, `nom=${montClapier}`);
  const card = cardOf(page, montClapier);
  await expect(card).toBeVisible();
  await expectRiver('red', 'with an explanation');
  await viewOf(card, 'related').click();
  await expectRiver('grey-blue', 'with related names');
  await viewOf(card, 'explanation').click();
  await expectRiver('red', 'with the explanation again');
  await goTo(page, 'theme=animal');
  await expectRiver('grey-blue', 'by a link');
});

test('a press on a related name opens its card in the same view, and so do back and forward', async ({ page }) => {
  const card = await open(page, montClapier);
  await press(page, viewOf(card, 'related'));
  // The farthest that is on the map.
  const at = placed(itsRelatives).length - 1;
  const relative = itsRelatives[at]!;
  await press(page, listedIn(card).nth(at).getByRole('button'));

  const next = cardOf(page, relative);
  await expect(next).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`#nom=${relative}$`));
  // Its button is gone, but whoever uses the keyboard goes on from the card. A photo of the map would take the focus away.
  await expect(next).toBeFocused();
  await expect(viewOf(next, 'related')).toHaveAttribute('aria-pressed', 'true');
  const others = relativesOf(relative);
  await expectListed(next, others);
  await expect.poll(() => joinedTo(page, relative, placed(others))).toEqual(placed(others));

  for (const [id, step] of [[montClapier, 'goBack'], [relative, 'goForward']] as const) {
    await page[step]();
    const shown = cardOf(page, id);
    await expect(viewOf(shown, 'related')).toHaveAttribute('aria-pressed', 'true');
    const its = relativesOf(id);
    await expectListed(shown, its);
    await expect.poll(() => joinedTo(page, id, placed(its))).toEqual(placed(its));
  }
});

test('a press on a related point opens its card in the same view, and one on another point the explanation', async ({ page }) => {
  // Points that stand well apart from all others, which the press could be for.
  const isApart = (id: string, others: string[], way: number) => others.every((other) => other === id || wayBetween(id, other) > way);
  const card = await open(page, montClapier);
  await viewOf(card, 'related').click();
  const all = [montClapier, ...placed(itsRelatives)];
  await expectInView(page, all);
  const pressPoint = async (id: string) => {
    const { x, y } = (await canvasOf(page).boundingBox())!;
    const [[right, down]] = (await spotsOf(page, [placeOf(id)!])) as [ScreenPoint];
    await page.mouse.click(x + right, y + down);
  };
  // The farthest of them.
  const relative = placed(itsRelatives).findLast((id) => isApart(id, all, 20))!;
  await pressPoint(relative);

  const next = cardOf(page, relative);
  await expect(viewOf(next, 'related')).toHaveAttribute('aria-pressed', 'true');
  const others = relativesOf(relative);
  await expectListed(next, others);
  await expect.poll(() => joinedTo(page, relative, placed(others))).toEqual(placed(others));
  await expectInView(page, [relative, ...placed(others)]);

  const { x, y, width, height } = (await canvasOf(page).boundingBox())!;
  const isFree = ([right, down]: ScreenPoint) =>
    right > 20 && down > 20 && right < width - 20 && down < height - 20
      ? canvasOf(page).evaluate((canvas, [x, y]) => document.elementFromPoint(x, y) === canvas, [x + right, y + down] as const)
      : false;
  const faded = placed(names.id).filter((id) => ![relative, ...others].includes(id) && isApart(id, placed(names.id), 6));
  const spots = await spotsOf(page, faded.map((id) => placeOf(id)!));
  const free = await Promise.all(spots.map(isFree));
  // A mountain can hide one, which then has no point to press and leaves the ground there white.
  const darkness = await darknessAt(await photo(page), spots);
  const another = faded.find((id, at) => free[at] && darkness[at]! > 30 && isApart(id, [relative, ...placed(others)], 40))!;
  const there = await matrixOf(page);
  await pressPoint(another);
  await expect.poll(() => openName(page)).toBe(another);
  await expect(viewOf(cardOf(page, another), 'explanation')).toHaveAttribute('aria-pressed', 'true');
  await settle(page);
  expect(await matrixOf(page), 'the point stays where it was pressed').toEqual(there);

  // Chosen again without a press, it can be far from what the map shows.
  await goTo(page, `nom=${montClapier}`);
  await expect(viewOf(cardOf(page, montClapier), 'explanation')).toHaveAttribute('aria-pressed', 'true');
  await settle(page);
  const wholeValley = await matrixOf(page);
  await viewOf(cardOf(page, montClapier), 'related').click();
  await expectInView(page, all);
  await goTo(page, `nom=${another}`);
  await expect(async () => {
    await settle(page);
    expect(await matrixOf(page), 'the whole valley').toEqual(wholeValley);
  }).toPass({ timeout: patience });
});

test.describe('with motion', () => {
  test.use({ contextOptions: { reducedMotion: 'no-preference' } });

  test('related names are in view also when the card is still on its way in', async ({ page }) => {
    const card = await open(page, montClapier);
    await viewOf(card, 'related').click();
    const [relative] = itsRelatives;
    await listedIn(card).first().getByRole('button').click();
    const next = cardOf(page, relative!);
    await expect(next).toBeVisible();
    await page.getByRole('button', { name: mapWords.wholeValley, exact: true }).click();
    await expect(next).toHaveCount(0);
    await settle(page);

    // On a phone the card comes from below, and the flight starts at once, because the groups are there already.
    await page.goForward();
    await expect(next).toBeVisible();
    await expectInView(page, [relative!, ...placed(relativesOf(relative!))], 12);
  });
});

test('a name alone has the nearest names of its theme, without arcs', async ({ page }) => {
  // Where the seven stand well apart, so that their points do not touch.
  const roomOf = (id: string) => {
    const all = [id, ...nearestOfThemeOf(id)];
    const ways = all.flatMap((one, at) => all.slice(0, at).map((other) => wayBetween(one, other)));
    return Math.min(...ways) / Math.max(...ways);
  };
  const id = placed(alone)
    .filter((each) => nearestOfThemeOf(each).length === 6)
    .map((each) => ({ each, room: roomOf(each) }))
    .reduce((one, other) => (other.room > one.room ? other : one)).each;
  const nearest = nearestOfThemeOf(id);
  const card = await open(page, id);
  await viewOf(card, 'related').click();

  await expect(card.getByText(related.noneNearest, { exact: true })).toBeVisible();
  await expectListed(card, nearest);
  await expectInView(page, [id, ...nearest]);
  expect(await expectNoArcs(page, [id, ...nearest]), 'names far enough away to tell').toBeGreaterThan(0);
  const others = placed(names.id).filter((each) => each !== id && !nearest.includes(each));
  const { width, height } = page.viewportSize()!;
  const spots = await spotsOf(page, [...nearest, ...others].map((each) => placeOf(each)!));
  const darkness = await darknessAt(await photo(page), spots);
  const lit = Math.min(...darkness.slice(0, nearest.length));
  expect(lit).toBeGreaterThan(120);
  const faded = darkness.filter((_, at) => at >= nearest.length && spots[at]![0] > 0 && spots[at]![0] < width && spots[at]![1] > 0 && spots[at]![1] < height);
  expect(median(faded) / lit, 'what the others have of that').toBeLessThan(0.7);
});

test('a name alone and without a position has names of its theme from its commune', async ({ page }) => {
  const offeredTo = (id: string) => names.id.filter((other) => other !== id && shareTheme(id, other) && shareCommune(id, other));
  const id = unplaced(alone).find((each) => {
    const offered = offeredTo(each);
    return offered.length <= 6 && placed(offered).length > 0 && unplaced(offered).length > 0;
  })!;
  const card = await openWithoutMap(page, id);
  await viewOf(card, 'related').click();
  await expect(card.getByText(related.noneInCommune, { exact: true })).toBeVisible();
  await expectListed(card, offeredTo(id));
});

test('a name alone whose theme is not known only says that it is alone', async ({ page }) => {
  const id = placed(alone).find((id) => !themesOf(id).length);
  test.skip(!id, 'no such name in the dataset');
  const card = await openWithoutMap(page, id!);
  await viewOf(card, 'related').click();
  await expect(card.getByText(related.none, { exact: true })).toBeVisible();
  await expect(card.locator('.related-names')).toHaveCount(0);
});

for (const language of languages) {
  test(`the card in ${language} says how many names share the word`, async ({ page }) => {
    // One of two, if possible with the other on no map.
    const pairs = families.map(([, ids]) => ids).filter((ids) => ids.every((each) => relativesOf(each).length === 1));
    const [id, other] = pairs.find(([, second]) => !placeOf(second!)) ?? pairs[0]!;
    const card = await openWithoutMap(page, id!, language);
    await viewOf(card, 'related', language).click();
    await expect(card.getByText(count(1, language), { exact: true })).toBeVisible();
    await expectListed(card, [other!], language);
  });
}

for (const { what, filter, isShown } of [
  { what: 'without a filter', filter: '', isShown: () => true },
  {
    what: 'with chosen themes',
    filter: '&theme=animal&theme=plant',
    isShown: (at: number) => themesOf(names.id[at]!).some((theme) => ['animal', 'plant'].includes(theme)),
  },
]) {
  test(`the other points fade, and have their colours again in the explanation, ${what}`, async ({ page }) => {
    const card = await open(page, montClapier, { filter });
    const others = names.id.filter((id, at) => placeOf(id) && isShown(at) && ![montClapier, ...itsRelatives].includes(id));
    /** How dark the points of the others are, those on the canvas. */
    const darkness = async () => {
      await settle(page);
      const { width, height } = (await canvasOf(page).boundingBox())!;
      const spots = await spotsOf(page, others.map((id) => placeOf(id)!));
      const inPicture = spots.filter(([x, y]) => x > 0 && y > 0 && x < width && y < height);
      return median(await darknessAt(await photo(page), inPicture));
    };
    const before = await darkness();
    expect(before).toBeGreaterThan(80);
    await viewOf(card, 'related').click();
    await expect(listedIn(card)).toHaveCount(itsRelatives.length);
    await expect.poll(() => joinedTo(page, montClapier, placed(itsRelatives))).toEqual(placed(itsRelatives));
    expect((await darkness()) / before, 'what is left of the darkness').toBeLessThan(0.7);
    const there = await matrixOf(page);

    await viewOf(card, 'explanation').click();
    await expect(listedIn(card)).toHaveCount(0);
    await expect.poll(async () => (await darkness()) / before).toBeGreaterThan(0.85);
    await expectNoArcs(page, [montClapier, ...placed(itsRelatives)]);
    // The visitor goes on from here.
    expect(await matrixOf(page)).toEqual(there);
  });

  test(`"whole valley" closes the card and shows the map as it opened, ${what}`, async ({ page }) => {
    await withoutTransitions(page);
    await followFrames(page);
    await page.goto(`/it/noms-et-origines/#${filter.slice(1)}`);
    await expectMap(page);
    await settle(page);
    const start = await photo(page);

    await page.evaluate((hash) => (location.hash = hash), `nom=${montClapier}${filter}`);
    const card = cardOf(page, montClapier);
    await viewOf(card, 'related').click();
    await expectInView(page, placed([montClapier, ...itsRelatives]));
    await page.getByRole('button', { name: mapWords.wholeValley, exact: true }).click();
    await expect(card).toHaveCount(0);
    await settle(page);
    expect(await differentPixels(start, await photo(page))).toBe(0);
  });
}

test('the other points fade also where no related name is on the map', async ({ page }) => {
  const group = unplaced(names.id).slice(0, 3);
  const card = await open(page, group[0]!, { group });
  const photoAtRest = async () => {
    await settle(page);
    return photo(page);
  };
  const spots = (await spotsOf(page, placed(names.id).map((id) => placeOf(id)!))).filter(([x, y]) => x > 0 && y > 0);
  const before = median(await darknessAt(await photoAtRest(), spots));
  expect(before).toBeGreaterThan(80);
  await viewOf(card, 'related').click();
  await expectListed(card, group.slice(1));
  await expect.poll(async () => median(await darknessAt(await photoAtRest(), spots)) / before).toBeLessThan(0.7);
});

test('a related name without a position is listed, and no arc leads to it', async ({ page }) => {
  const id = placed(mixedGroup)[0]!;
  const others = relativesOf(id);
  const card = await open(page, id);
  await viewOf(card, 'related').click();
  await expectListed(card, others);
  await expect(listedIn(card).filter({ hasText: notOnMap })).toHaveCount(unplaced(others).length);

  const onMap = placed(others);
  await expectInView(page, [id, ...onMap]);
  await expect.poll(() => joinedTo(page, id, onMap)).toEqual(onMap);
  // The arcs stay between the names: none runs out of the picture.
  const { pixels, width, height } = await redOf(await photo(page));
  expect(pixels.filter(([x, y]) => x < 2 || y < 2 || x > width - 3 || y > height - 3)).toEqual([]);
});

test('from a name without a position its relatives light up, without arcs', async ({ page }) => {
  const id = unplaced(mixedGroup)[0]!;
  const others = relativesOf(id);
  const card = await open(page, id);
  await viewOf(card, 'related').click();
  await expectListed(card, others);

  const onMap = placed(others);
  await expectInView(page, onMap);
  let pairs = 0;
  for (const each of onMap) pairs += await expectNoArcs(page, [each, ...onMap.filter((other) => other !== each)]);
  expect(pairs, 'names far enough apart to tell').toBeGreaterThan(0);
  const spots = await spotsOf(page, onMap.map((each) => placeOf(each)!));
  for (const darkness of await darknessAt(await photo(page), spots)) expect(darkness).toBeGreaterThan(120);
});

test('when the groups do not load, the card does not call the name alone, and its button asks again', async ({ page }) => {
  let isDown = true;
  await page.route('**/data/families.json', (route) => (isDown ? route.abort() : route.continue()));
  const card = await openWithoutMap(page, montClapier);
  await viewOf(card, 'related').click();

  const again = card.getByRole('button', { name: tryAgain, exact: true });
  await expect(again).toBeVisible();
  await expect(card.getByText(related.none)).toHaveCount(0);
  await expect(listedIn(card)).toHaveCount(0);

  isDown = false;
  await again.click();
  await expectListed(card, itsRelatives);
  await expect(again).toHaveCount(0);
});

test('the view passes the accessibility rules', async ({ page }) => {
  const card = await openWithoutMap(page, montClapier);
  await viewOf(card, 'related').click();
  await expect(listedIn(card)).toHaveCount(itsRelatives.length);

  const { violations } = await new AxeBuilder({ page })
    .include('main')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'cat.aria', 'cat.name-role-value'])
    .analyze();
  expect(violations.flatMap(({ id, nodes }) => nodes.map(({ html }) => `${id}: ${html}`))).toEqual([]);
});
