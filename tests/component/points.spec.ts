import { test, type Page } from '@playwright/test';
import type { Goal } from '../../src/map/camera';
import type { ShownName } from '../../src/map/points';
import type { Place } from '../../src/map/surface';
import { startTop } from '../../src/map/view';
import {
  address,
  canvasOf,
  differentPixels,
  expect,
  expectMap,
  namesFile,
  patience,
  photograph,
  withoutTransitions,
} from './map';
import {
  fly,
  followFrames,
  green,
  magenta,
  openMapAlone,
  settle,
  spotOf,
  spotsOf,
  type KeptWindow,
} from './map-alone';

test.describe.configure({ timeout: 4 * patience });
// The camera then takes its new place at once.
test.use({ contextOptions: { reducedMotion: 'reduce' }, hasTouch: true, actionTimeout: patience });

type Point = [x: number, y: number];

/** Every name of the newest dataset that has a position. */
const names = namesFile.id.flatMap((id, at): ShownName[] => {
  const [x, y] = [namesFile.x[at], namesFile.y[at]];
  if (x == null || y == null) return [];
  const approximate = namesFile.words.status[namesFile.status[at]!] === 'approximate';
  return [{ id, name: namesFile.name[at]!, x, y, approximate, colour: '#1d1d1f' }];
});

// Places that stay where they are when a new dataset moves, adds or removes names.
const fixed = (name: string, x: number, y: number): ShownName => ({ id: name, name, x, y, approximate: false, colour: '#1d1d1f' });
const pontSaintMartin = fixed('Pont-Saint-Martin', 874, 491.5);
/** 1.1 map units from the one above. */
const alGuet = fixed('Al Guèt', 875.1, 491.3);
const aosta = fixed('Aosta', 456.1, 310.8);
/** Outside the terrain. */
const monteRosa = fixed('Monte Rosa', 940.7, 68.2);

/** These places among all names of the dataset that are far enough away not to come into their way. */
const among = (places: ShownName[]) => [
  ...places,
  ...names.filter(({ x, y }) => places.every((place) => Math.hypot(place.x - x, place.y - y) > 60)),
];

const over = ({ x, y }: { x: number; y: number }, distance: number): Goal => ({ x, y, distance });

async function show(page: Page, shown: ShownName[], chosen?: ShownName) {
  await page.evaluate(([shown, chosen]) => (window as unknown as KeptWindow).kept.map.show(shown, chosen), [
    shown,
    chosen?.id,
  ] as const);
  await settle(page);
}

const placeOf = async (page: Page, place: Place) => (await spotsOf(page, [place]))[0]!;

/** The names that the map chose since the last call. */
async function chosen(page: Page) {
  await settle(page);
  return page.evaluate(() => (window as unknown as KeptWindow).kept.chosen.splice(0));
}

/** What a click chooses so many pixels beside a place. */
async function clickOn(page: Page, place: { x: number; y: number }, [dx, dy]: Point = [0, 0]) {
  const [x, y] = await placeOf(page, place);
  await page.mouse.click(x + dx, y + dy);
  return chosen(page);
}

type Box = Record<'left' | 'top' | 'right' | 'bottom', number>;
const isOver = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** The names that stand on the map, with their boxes. */
const labelsOf = (page: Page) =>
  page.locator('.map-labels > *').evaluateAll((all) =>
    all
      .filter((label) => label.checkVisibility({ visibilityProperty: true, opacityProperty: true }))
      .map((label) => {
        const { left, top, right, bottom } = label.getBoundingClientRect();
        return { text: label.textContent!.trim(), left, top, right, bottom };
      }),
  );

const textsOf = async (page: Page) => (await labelsOf(page)).map(({ text }) => text).sort();

test('a click reaches 14 pixels, a tap 26, and a drag chooses nothing', { tag: '@phone' }, async ({ page }) => {
  await openMapAlone(page);
  await show(page, [aosta]);
  await fly(page, over(aosta, 200));

  // To the left, where the height of the point makes no difference and no name is written.
  expect(await clickOn(page, aosta, [-12, 0]), 'click in reach').toEqual([aosta.id]);
  expect(await clickOn(page, aosta, [-16, 0]), 'click out of reach').toStrictEqual([]);
  const [x, y] = await placeOf(page, aosta);
  await page.touchscreen.tap(x - 24, y);
  expect(await chosen(page), 'tap in reach').toEqual([aosta.id]);
  await page.touchscreen.tap(x - 28, y);
  expect(await chosen(page), 'tap out of reach').toStrictEqual([]);

  await page.mouse.click(x, y, { button: 'right' });
  expect(await chosen(page), 'right button').toEqual([]);

  // No hand keeps the mouse quite still.
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 2, y + 1);
  await page.mouse.up();
  expect(await chosen(page), 'click that slips').toEqual([aosta.id]);

  // The map goes with the pointer, which so stays on the point.
  for (const way of [[9], [40, 0]]) {
    const [fromX, fromY] = await placeOf(page, aosta);
    await page.mouse.move(fromX, fromY);
    await page.mouse.down();
    for (const dx of way) await page.mouse.move(fromX + dx, fromY, { steps: 4 });
    await page.mouse.up();
    expect(await chosen(page), `drag by ${way.join(', then to ')}`).toEqual([]);
  }
});

test('only the given names show, each in its colour, and only they can be chosen', async ({ page }) => {
  await openMapAlone(page);
  await show(page, among([pontSaintMartin, alGuet]));
  await fly(page, over(pontSaintMartin, 100));
  expect(await clickOn(page, pontSaintMartin)).toEqual([pontSaintMartin.id]);

  const one = { ...alGuet, colour: magenta };
  await show(page, [one]);
  expect(await clickOn(page, pontSaintMartin, [-12, 0])).toEqual([]);
  expect(await clickOn(page, alGuet)).toEqual([alGuet.id]);
  expect((await spotOf(page, magenta)).pixels).toBeGreaterThan(0);
  expect(await textsOf(page)).toEqual([alGuet.name]);

  const other = { ...pontSaintMartin, colour: green };
  await show(page, [one, other]);
  expect((await spotOf(page, magenta)).pixels).toBeGreaterThan(0);
  const plain = await spotOf(page, green);
  expect(plain.pixels).toBeGreaterThan(0);
  const [x, y] = await placeOf(page, pontSaintMartin);
  expect(Math.hypot((plain.left + plain.right) / 2 - x, (plain.top + plain.bottom) / 2 - y)).toBeLessThan(4);

  // The chosen one stands out, and its name is written.
  await show(page, [one, other], other);
  expect((await spotOf(page, green)).pixels).toBeGreaterThan(plain.pixels * 1.5);
  expect(await textsOf(page)).toContain(pontSaintMartin.name);

  const photoOf = async (approximate: boolean) => {
    await show(page, [{ ...other, approximate }], other);
    return photograph(page, 'canvas.map');
  };
  expect(await differentPixels(await photoOf(false), await photoOf(true)), 'an approximate position').toBeGreaterThan(20);

  // Outside the terrain, where the ground has no height of its own.
  await show(page, [monteRosa]);
  await fly(page, over(monteRosa, 200));
  expect(await clickOn(page, monteRosa)).toEqual([monteRosa.id]);

  await fly(page, over(pontSaintMartin, 100));
  await show(page, []);
  expect(await clickOn(page, alGuet)).toEqual([]);
  expect((await spotOf(page, magenta)).pixels).toBe(0);
  expect((await spotOf(page, green)).pixels).toBe(0);
  expect(await labelsOf(page)).toEqual([]);
});

test('names stand beside their points where there is room', async ({ page }) => {
  await openMapAlone(page);
  await show(page, names);
  const { width, height } = page.viewportSize()!;

  for (const goal of [{}, over(aosta, 300)]) {
    await fly(page, goal);
    const labels = await labelsOf(page);
    expect(labels.length).toBeGreaterThan(5);
    for (const [at, { text, left, top, right, bottom }] of labels.entries()) {
      const places = await Promise.all(names.filter(({ name }) => name === text).map((name) => placeOf(page, name)));
      const ways = places.map(([x, y]) => Math.hypot(Math.max(left - x, x - right, 0), (top + bottom) / 2 - y));
      expect(Math.min(...ways), `way from "${text}" to its point`).toBeLessThan(30);
      expect(left >= 0 && top >= 0 && right <= width && bottom <= height, `"${text}" is whole`).toBe(true);
      const covered = labels.slice(at + 1).filter((other) => isOver(other, { left, top, right, bottom }));
      expect(covered.map((other) => other.text), `names over "${text}"`).toEqual([]);
    }
  }
});

test('a press on a written name chooses it, whatever points lie under it, and a drag from there moves the map', { tag: '@phone' }, async ({ page }) => {
  await openMapAlone(page);
  // Many points around Aosta, each with only a dot for a name.
  const around = Array.from({ length: 400 }, (_, at) => ({
    ...fixed('·', aosta.x + ((at % 20) - 9.5) * 2, aosta.y + (Math.floor(at / 20) - 9.5) * 2),
    id: `${at}`,
  }));
  await show(page, [aosta, ...around]);
  await fly(page, over(aosta, 300));
  const boxOf = async () => (await labelsOf(page)).find(({ text }) => text === aosta.name)!;

  const box = await boxOf();
  const middle = [(box.left + box.right) / 2, (box.top + box.bottom) / 2] as const;
  for (const [x, y] of [middle, [box.left + 1, box.top + 1], [box.right - 1, box.bottom - 1]] as const) {
    await page.mouse.click(x, y);
    expect(await chosen(page), 'click').toEqual([aosta.id]);
    await page.touchscreen.tap(x, y);
    expect(await chosen(page), 'tap').toEqual([aosta.id]);
  }
  await page.mouse.click(middle[0], box.bottom + 4);
  expect(await chosen(page), 'below the name').not.toEqual([aosta.id]);

  await page.mouse.move(...middle);
  await page.mouse.down();
  await page.mouse.move(middle[0] + 40, middle[1], { steps: 4 });
  await page.mouse.up();
  expect(await chosen(page), 'drag').toEqual([]);
  expect((await boxOf()).left - box.left).toBeGreaterThan(30);
});

/** The boxes of what the page lays over the map. */
const coversOf = (page: Page) =>
  page
    .locator('main .glass, main .map-credit, main .filter-row')
    .evaluateAll((all) => all.map((element) => element.getBoundingClientRect().toJSON() as Box));

test('the page of the map shows the names of the dataset, clear of what lies over the map, and a press on a point opens its card', async ({ page }) => {
  await withoutTransitions(page);
  await followFrames(page);
  await page.goto(address);
  await expectMap(page);
  await expect.poll(async () => (await labelsOf(page)).length).toBeGreaterThan(5);
  await settle(page);

  const [labels, covers] = [await labelsOf(page), await coversOf(page)];
  // A later dataset may leave it out.
  const best = names.filter(({ name }) => name === 'Mont Blanc').map(({ name }) => name);
  expect(labels.map(({ text }) => text)).toEqual(expect.arrayContaining(best));
  // The search field, the filter's row and its line, the buttons and the credit.
  expect(covers.length).toBeGreaterThan(4);
  const under = labels.filter((label) => covers.some((box) => isOver(label, box)));
  expect(under.map(({ text }) => text), 'names under something').toEqual([]);

  // Of the names not written yet, the one with the most room around its point.
  const { x: left, y: top, width, height } = (await canvasOf(page).boundingBox())!;
  const roomOf = (one: ShownName) =>
    Math.min(...names.filter((other) => other !== one).map(({ x, y }) => Math.hypot(x - one.x, y - one.y)));
  const candidates = names.map((name) => ({ name, room: roomOf(name) })).sort((a, b) => b.room - a.room);
  for (const { name } of candidates) {
    const [x, y] = await placeOf(page, name);
    const [across, down] = [left + x, top + y];
    if (x < 0 || x > width || y < startTop || y > height) continue;
    if (labels.some(({ text }) => text === name.name)) continue;
    if (labels.some((box) => isOver(box, { left: across, right: across, top: down, bottom: down }))) continue;
    // Something else would get the click.
    const isFree = (canvas: Element, [x, y]: Point) => document.elementFromPoint(x, y) === canvas;
    if (!(await canvasOf(page).evaluate(isFree, [across, down] as Point))) continue;
    await page.mouse.click(across, down);
    const card = page.locator('main').getByRole('region', { name: name.name, exact: true });
    await expect(card.locator('.card-text').first()).toBeVisible();
    // A name does not show where its own card lies over it.
    if (!(await canvasOf(page).evaluate(isFree, [across, down] as Point))) {
      await page.goBack();
      await expect(card).toHaveCount(0);
      continue;
    }
    await expect.poll(() => textsOf(page)).toContain(name.name);
    return;
  }
  throw new Error('No point is free for a click.');
});
