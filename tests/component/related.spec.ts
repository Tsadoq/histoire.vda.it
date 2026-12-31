import { readFileSync } from 'node:fs';
import { AxeBuilder } from '@axe-core/playwright';
import { test, type Locator, type Page } from '@playwright/test';
import it from '../../src/texts/it.json' with { type: 'json' };
import type { Place } from '../../src/map/surface';
import { counted } from '../../src/number';
import { tabTo } from './keyboard';
import {
  address,
  canvasOf,
  expect,
  expectMap,
  patience,
  photograph,
  pixelsOf,
  withoutTransitions,
} from './map';
import { followFrames, paintGround, redOf, settle, spotsOf, type ScreenPoint } from './map-alone';
import { names } from './name-list';

test.describe.configure({ timeout: 4 * patience });
// The camera then takes its new place at once.
test.use({ contextOptions: { reducedMotion: 'reduce' }, actionTimeout: patience });

const { card: words, related, notOnMap, tryAgain } = it.names;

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

const cardOf = (page: Page, id: string) =>
  page.getByRole('main').getByRole('region', { name: nameOf(id), exact: true });
const viewsOf = (card: Locator) => card.getByRole('group', { name: words.views.label, exact: true });
const viewOf = (card: Locator, view: 'explanation' | 'related') =>
  viewsOf(card).getByRole('button', { name: words.views[view], exact: true });
/** The names that the card lists. */
const listedIn = (card: Locator) => card.locator('.related-names').getByRole('listitem');

const soft = expect.configure({ soft: true });

const count = (number: number) => counted('it', related.count, number);

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Exactly these names in this order; those without a position say so. */
async function expectListed(card: Locator, ids: string[], check = expect) {
  const note = escaped(notOnMap);
  await check(listedIn(card)).toHaveText(
    ids.map((id) => new RegExp(`^${escaped(nameOf(id))}${placeOf(id) ? '' : `\\P{L}*${note}\\P{L}*`}$`, 'u')),
  );
}

async function press(page: Page, target: Locator) {
  await expect(target).toBeVisible();
  await tabTo(page, target);
  await page.keyboard.press('Enter');
}

/** Opens a name by its link, on a white map without the river. */
async function open(page: Page, id: string) {
  await withoutTransitions(page);
  await followFrames(page);
  await paintGround(page, '#fff');
  await page.goto(`/it/noms-et-origines/#nom=${id}`);
  await expectMap(page);
  const card = cardOf(page, id);
  await expect(card).toBeVisible();
  await settle(page);
  return card;
}

/** Opens a card where the map does not matter. */
async function openWithoutMap(page: Page, id: string) {
  // Never answered: the map then neither starts nor says that it failed.
  await page.route('**/data/heights.bin', () => {});
  await page.goto(`${address}#nom=${id}`);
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
 * How many pixels right around each of these names have the red of the arcs: with a red point 40 or more, with an arc
 * alone up to about 20. The arcs hide from `darknessAt` whether there is a point.
 */
async function redPixelsAround(page: Page, ids: string[]) {
  await settle(page);
  const { data, width } = await pixelsOf(await photo(page));
  const spots = await spotsOf(page, ids.map((id) => placeOf(id)!));
  return spots.map(([x, y]) => {
    let count = 0;
    for (let row = Math.floor(y) - 6; row <= y + 6; row++) {
      for (let column = Math.floor(x) - 6; column <= x + 6; column++) {
        if (Math.hypot(column + 0.5 - x, row + 0.5 - y) >= 6) continue;
        const [red, green] = data.subarray((row * width + column) * 3);
        if (red! - green! > 80) count++;
      }
    }
    return count;
  });
}

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;

/** Waits until all these names are on the free part of the map, under nothing that the page lays over it. */
async function expectInView(page: Page, ids: string[], room = 0, check = expect) {
  await check(async () => {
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

test('the card offers the two views that there are, opens with the explanation, and passes the accessibility rules', async ({ page }) => {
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

  const { violations } = await new AxeBuilder({ page })
    .include('main')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'cat.aria', 'cat.name-role-value'])
    .analyze();
  expect(violations.flatMap(({ id, nodes }) => nodes.map(({ html }) => `${id}: ${html}`))).toEqual([]);

  await press(page, viewOf(card, 'explanation'));
  await expect(viewOf(card, 'explanation')).toHaveAttribute('aria-pressed', 'true');
  await expect(listedIn(card)).toHaveCount(0);
  await expect(card.locator('dl')).toBeVisible();
});

test('the names from the same word light up in red, joined by arcs, all in view, until the explanation is back', async ({ page }) => {
  const card = await open(page, montClapier);
  await press(page, viewOf(card, 'related'));

  await expect(card.getByText(count(itsRelatives.length), { exact: true })).toBeVisible();
  await expectListed(card, itsRelatives);

  const onMap = placed(itsRelatives);
  await expectInView(page, [montClapier, ...onMap]);
  await expect.poll(() => joinedTo(page, montClapier, onMap)).toEqual(onMap);
  for (const pixels of await redPixelsAround(page, [montClapier, ...onMap])) expect(pixels).toBeGreaterThan(30);

  await viewOf(card, 'explanation').click();
  await expect.poll(async () => (await redOf(await photo(page))).pixels.length, 'red pixels on the map').toBe(0);
});

test('all of the largest group are in view, and a phone that is turned shows related names again', { tag: '@phone' }, async ({ page, context }) => {
  test.slow();
  // In a page of its own, and softly, so that a fault here does not hide those below.
  await test.step('all of the largest group are in view', async () => {
    const tab = await context.newPage();
    const [, ids] = families.reduce((one, other) => (other[1].length > one[1].length ? other : one));
    const first = placed(ids)[0]!;
    // All groups of its first name, because that is what the card shows.
    const others = relativesOf(first);
    const card = await open(tab, first);
    await viewOf(card, 'related').click();
    await soft(listedIn(card)).toHaveCount(others.length);
    await expectInView(tab, [first, ...placed(others)], 0, soft);
    await tab.close();
  });

  await test.step('a phone that is turned shows the related names again', async () => {
    const card = await open(page, montClapier);
    await viewOf(card, 'related').click();
    const all = [montClapier, ...placed(itsRelatives)];
    await expectInView(page, all, 12);
    for (const [width, height] of [[844, 390], [390, 844]] as const) {
      await page.setViewportSize({ width, height });
      await expect.poll(async () => (await canvasOf(page).boundingBox())!.width).toBe(width);
      await expectInView(page, all, 12);
      await expect.poll(() => joinedTo(page, montClapier, all.slice(1))).toEqual(all.slice(1));
    }
  });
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

test('a related name without a position is listed without an arc, and a name alone has the nearest names of its theme', async ({ page, context }) => {
  test.slow();
  // In a page of its own, and softly, so that a fault here does not hide those below.
  await test.step('a related name without a position is listed, and no arc leads to it', async () => {
    const tab = await context.newPage();
    const id = placed(mixedGroup)[0]!;
    const others = relativesOf(id);
    const card = await open(tab, id);
    await viewOf(card, 'related').click();
    await expectListed(card, others, soft);
    await soft(listedIn(card).filter({ hasText: notOnMap })).toHaveCount(unplaced(others).length);

    const onMap = placed(others);
    await expectInView(tab, [id, ...onMap], 0, soft);
    await soft.poll(() => joinedTo(tab, id, onMap)).toEqual(onMap);
    // The arcs stay between the names: none runs out of the picture.
    const { pixels, width, height } = await redOf(await photo(tab));
    soft(pixels.filter(([x, y]) => x < 2 || y < 2 || x > width - 3 || y > height - 3)).toEqual([]);
    await tab.close();
  });

  await test.step('a name alone has the nearest names of its theme, without arcs', async () => {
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
});

test('when the related names do not load, the card does not call the name alone, and its button asks again', async ({ page }) => {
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
