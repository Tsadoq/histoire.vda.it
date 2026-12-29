import { test, type Page } from '@playwright/test';
import type { Goal } from '../../src/map/camera';
import { grey, type ShownName } from '../../src/map/points';
import type { Place } from '../../src/map/surface';
import { startTop } from '../../src/map/view';
import it from '../../src/texts/it.json' with { type: 'json' };
import {
  address,
  canvasOf,
  differentPixels,
  expect,
  expectMap,
  firstNames,
  namesFile,
  patience,
  photograph,
  pixelsOf,
  withoutTransitions,
} from './map';
import {
  fly,
  followFrames,
  green,
  lose,
  magenta,
  openMapAlone,
  restore,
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
/** In the valley floor, with a mountain 28 map units above the line to a low camera in the north. */
const entreves = fixed('Entrèves', 139.6, 203.4);
/** Outside the terrain, the first two at the same place. */
const monteRosa = fixed('Monte Rosa', 940.7, 68.2);
const puntaDufour = fixed('Punta Dufour', 940.7, 68.2);
const aiguilleDeChenavier = fixed('Aiguille de Chenavier', 184.8, 66.7);
const emptyGround = { x: 605, y: 405 };

/** These places among all names of the dataset that are far enough away not to come into their way. */
const among = (places: ShownName[], ...empty: { x: number; y: number }[]) => [
  ...places,
  ...names.filter(({ x, y }) => [...places, ...empty].every((place) => Math.hypot(place.x - x, place.y - y) > 60)),
];

const over = ({ x, y }: { x: number; y: number }, distance: number): Goal => ({ x, y, distance });
/** Two views of Entrèves. */
const fromAbove: Goal = { ...over(entreves, 200), azimuth: 0, pitch: 1.5 };
const behindTheMountain: Goal = { ...fromAbove, azimuth: Math.PI, pitch: 0.28 };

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

test('a click on a point chooses its name, and one on empty ground chooses nothing', async ({ page }) => {
  await openMapAlone(page);
  // In this order the name of neither of the first two is written over the point of the other.
  await show(page, among([alGuet, pontSaintMartin, monteRosa, puntaDufour, aiguilleDeChenavier], emptyGround));

  await fly(page, over(pontSaintMartin, 100));
  expect(await clickOn(page, pontSaintMartin)).toEqual([pontSaintMartin.id]);
  expect(await clickOn(page, alGuet)).toEqual([alGuet.id]);
  // Both are in reach, and the first one given is not the closest.
  await fly(page, over(pontSaintMartin, 200));
  expect(await clickOn(page, pontSaintMartin)).toEqual([pontSaintMartin.id]);

  await fly(page, over(emptyGround, 200));
  expect(await clickOn(page, emptyGround)).toEqual([]);

  // Outside the terrain, where the ground has no height of its own.
  for (const name of [monteRosa, aiguilleDeChenavier]) {
    await fly(page, over(name, 200));
    expect(await clickOn(page, name)).toEqual([name.id]);
  }
});

test('a mountain hides the points behind it', async ({ page }) => {
  await openMapAlone(page);
  await show(page, among([entreves]));

  await fly(page, behindTheMountain);
  expect(await clickOn(page, entreves)).toEqual([]);
  await fly(page, fromAbove);
  expect(await clickOn(page, entreves)).toEqual([entreves.id]);

  await show(page, [{ ...entreves, colour: green }]);
  expect((await spotOf(page, green)).pixels).toBeGreaterThan(0);
  expect(await textsOf(page)).toEqual([entreves.name]);
  await fly(page, behindTheMountain);
  expect((await spotOf(page, green)).pixels).toBe(0);
  expect(await labelsOf(page)).toEqual([]);
});

test('a click reaches 14 pixels, a tap 26, and a drag chooses nothing', async ({ page }) => {
  await openMapAlone(page);
  await show(page, [aosta]);
  await fly(page, over(aosta, 200));

  // To the left, where the height of the point makes no difference and no name is written.
  expect(await clickOn(page, aosta, [-12, 0]), 'click in reach').toEqual([aosta.id]);
  expect(await clickOn(page, aosta, [-16, 0]), 'click out of reach').toEqual([]);
  const [x, y] = await placeOf(page, aosta);
  await page.touchscreen.tap(x - 24, y);
  expect(await chosen(page), 'tap in reach').toEqual([aosta.id]);
  await page.touchscreen.tap(x - 28, y);
  expect(await chosen(page), 'tap out of reach').toEqual([]);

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

test('a point whose centre lies outside the canvas still shows the part inside', async ({ page }) => {
  await openMapAlone(page);
  const name = { ...aosta, colour: green };
  await show(page, [name], name);
  let middle = { x: aosta.x, y: aosta.y };
  await fly(page, { ...middle, distance: 100, pitch: 1.5 });
  const { width, height } = page.viewportSize()!;

  const edges: Record<string, Point> = {
    left: [-2, height / 2],
    right: [width + 2, height / 2],
    top: [width / 2, -2],
    bottom: [width / 2, height + 2],
  };
  for (const [edge, [x, y]] of Object.entries(edges)) {
    const miss = async (): Promise<Point> => {
      const [atX, atY] = await placeOf(page, aosta);
      return [atX - x, atY - y];
    };
    for (let tries = 0; tries < 12 && Math.hypot(...(await miss())) > 0.2; tries++) {
      const [right, down] = await miss();
      const [here, beside] = [await placeOf(page, aosta), await placeOf(page, { ...aosta, x: aosta.x + 0.1 })];
      const unit = (beside[0] - here[0]) * 10;
      middle = { x: middle.x + right / unit, y: middle.y + down / unit };
      await fly(page, middle);
    }
    expect(Math.hypot(...(await miss())), `way to the place at the ${edge}`).toBeLessThan(0.3);
    expect((await spotOf(page, green)).pixels, `pixels at the ${edge}`).toBeGreaterThan(8);
  }
});

test('a point is round, and an approximate position looks different', async ({ page }) => {
  await openMapAlone(page);
  await fly(page, over(aosta, 200));
  const look = async (approximate: boolean) => {
    const name = { ...aosta, approximate, colour: green };
    await show(page, [name], name);
    const spot = await spotOf(page, green);
    expect(spot.pixels).toBeGreaterThan(0);
    return { ...spot, photo: await photograph(page, 'canvas.map') };
  };

  const exact = await look(false);
  const [across, down] = [exact.right - exact.left, exact.bottom - exact.top];
  expect(Math.abs(across - down)).toBeLessThanOrEqual(1);
  // A circle fills 0.79 of the square around it.
  expect(exact.pixels / (across * down)).toBeGreaterThan(0.6);
  expect(exact.pixels / (across * down)).toBeLessThan(0.93);
  const [x, y] = await placeOf(page, aosta);
  expect(Math.hypot((exact.left + exact.right) / 2 - x, (exact.top + exact.bottom) / 2 - y)).toBeLessThan(4);

  expect(await differentPixels(exact.photo, (await look(true)).photo)).toBeGreaterThan(20);

  await show(page, [{ ...aosta, colour: '#1f6fd1' }]);
  const { data, width } = await pixelsOf(await photograph(page, 'canvas.map'));
  const middle = Math.floor((exact.top + exact.bottom) / 2) * width + Math.floor((exact.left + exact.right) / 2);
  const colour = [...data.subarray(middle * 3, middle * 3 + 3)];
  for (const [at, value] of [0x1f, 0x6f, 0xd1].entries()) expect(Math.abs(colour[at]! - value), `${colour}`).toBeLessThan(4);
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

test('a press on a written name chooses it, whatever points lie under it, and a drag from there moves the map', async ({ page }) => {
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

test('names follow the size of the letters', async ({ page }) => {
  await openMapAlone(page);
  await show(page, [aosta, monteRosa]);
  const highOf = async () => (await labelsOf(page)).map(({ top, bottom }) => bottom - top);
  const [before] = await highOf();
  await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
  await expect.poll(async () => (await highOf())[0]! / before!).toBeCloseTo(2, 1);
  // The point stands beside the middle of the larger name too.
  const { top, bottom } = (await labelsOf(page))[0]!;
  expect(Math.abs((top + bottom) / 2 - (await placeOf(page, aosta))[1])).toBeLessThan(3);
});

/** Lays something with the look of a panel or of the credit over the map, or takes all of it away. */
async function cover(page: Page, ...boxes: Box[]) {
  await page.evaluate((boxes) => {
    for (const old of document.querySelectorAll('.glass, .map-credit')) old.remove();
    for (const [at, { left, top, right, bottom }] of boxes.entries()) {
      const panel = document.createElement('div');
      panel.className = at % 2 ? 'map-credit' : 'glass';
      panel.style.cssText = `position: fixed; left: ${left}px; top: ${top}px; width: ${right - left}px; height: ${bottom - top}px`;
      document.body.append(panel);
    }
  }, boxes);
}

test('names keep clear of what lies over the map', async ({ page }) => {
  await openMapAlone(page);
  await show(page, names);
  const before = await labelsOf(page);
  // Where names were written just now.
  const [first, last] = [before[0]!, before.at(-1)!];

  await cover(page, first, last);
  await show(page, names);
  const after = await labelsOf(page);
  expect(after.length).toBeGreaterThan(5);
  for (const box of [first, last]) {
    const covering = after.filter((label) => isOver(label, box));
    expect(covering.map(({ text }) => text), `names over the box where "${box.text}" was`).toEqual([]);
  }

  await cover(page);
  await show(page, names);
  expect(await textsOf(page)).toEqual(before.map(({ text }) => text).sort());
});

test('the chosen name shows also where there is no room beside its point, or a mountain before it', async ({ page }) => {
  await openMapAlone(page);
  await show(page, [aosta], aosta);
  await fly(page, over(aosta, 200));
  const { width, height } = page.viewportSize()!;
  /** Fails unless the name is whole and close to its point. */
  const expectName = async () => {
    const labels = await labelsOf(page);
    expect(labels.map(({ text }) => text)).toEqual([aosta.name]);
    const { left, top, right, bottom } = labels[0]!;
    expect(left >= 0 && right <= width && top >= startTop && bottom <= height, 'is whole').toBe(true);
    const [x, y] = await placeOf(page, aosta);
    const way = Math.hypot(Math.max(left - x, x - right, 0), Math.max(top - y, y - bottom, 0));
    expect(way, 'way to its point').toBeLessThan(30);
  };
  /** Leaves only a strip of 60 pixels free, with the point in its middle. */
  const crowd = async () => {
    const [x, y] = await placeOf(page, aosta);
    const [top, bottom] = [y - 60, y + 60];
    await cover(page, { left: 0, top, right: x - 30, bottom }, { left: x + 30, top, right: width, bottom });
    await show(page, [aosta], aosta);
  };

  let [x, y] = await placeOf(page, aosta);
  await expectName();
  await crowd();
  await expectName();

  // Close under the header, where there is no room above either.
  await cover(page);
  // One drag falls short where the ground is not as high as the place looked at.
  for (let drags = 0; drags < 10 && y > startTop + 30; drags++) {
    await page.evaluate(
      ([x, y, to]) => (window as unknown as KeptWindow).kept.map.grab([x!, y!], [x!, to!]),
      [x, y, startTop + 25],
    );
    await settle(page);
    [x, y] = await placeOf(page, aosta);
  }
  expect(y).toBeLessThan(startTop + 31);
  expect(y).toBeGreaterThan(startTop);
  await crowd();
  await expectName();

  // The point shows with it, and whole.
  await cover(page);
  const name = { ...entreves, colour: green };
  await show(page, [name], name);
  await fly(page, fromAbove);
  const { pixels } = await spotOf(page, green);
  await fly(page, behindTheMountain);
  expect(await textsOf(page)).toEqual([entreves.name]);
  expect((await spotOf(page, green)).pixels / pixels).toBeGreaterThan(0.95);

  // Only as long as it is the chosen one.
  await show(page, [name, aosta], aosta);
  expect((await spotOf(page, green)).pixels).toBe(0);
});

test('related names show before a mountain too, larger, while all others fade without their names', async ({ page }) => {
  await openMapAlone(page);
  const related = { ...entreves, colour: magenta };
  const other = { ...aosta, colour: green };
  /** How green the map is around the other one. */
  const greenOf = async () => {
    const [x, y] = (await placeOf(page, other)).map(Math.round) as Point;
    const { data, width } = await pixelsOf(await photograph(page, 'canvas.map'));
    let sum = 0;
    for (let down = y - 12; down <= y + 12; down++) {
      for (let at = (down * width + x - 12) * 3; at <= (down * width + x + 12) * 3; at += 3) {
        sum += data[at + 1]! - Math.max(data[at]!, data[at + 2]!);
      }
    }
    return sum;
  };
  const photoOf = async (isOpen: boolean) => {
    await show(page, isOpen ? [{ ...other, isRelated: false }, { ...related, isRelated: true }] : [other, related]);
    return { related: await spotOf(page, magenta), texts: await textsOf(page) };
  };

  const middle = { x: (entreves.x + aosta.x) / 2, y: (entreves.y + aosta.y) / 2 };
  await fly(page, { ...over(middle, page.viewportSize()!.width > 860 ? 700 : 2200), pitch: 1.5 });
  await show(page, [related]);
  const without = await greenOf();
  const plain = await photoOf(false);
  const plainGreen = (await greenOf()) - without;
  const lit = await photoOf(true);
  const fadedGreen = (await greenOf()) - without;
  expect(plain.texts).toEqual([aosta.name, entreves.name].sort());
  expect(lit.texts).toEqual([entreves.name]);
  expect(lit.related.pixels / plain.related.pixels, 'the related one').toBeGreaterThan(1.1);
  expect(plainGreen).toBeGreaterThan(0);
  expect(fadedGreen / plainGreen, 'the other one').toBeLessThan(0.6);
  expect(fadedGreen / plainGreen, 'the other one').toBeGreaterThan(0.1);

  await fly(page, behindTheMountain);
  expect((await photoOf(false)).related.pixels, 'behind the mountain').toBe(0);
  const before = await photoOf(true);
  expect(before.related.pixels).toBeGreaterThan(0);
  expect(before.texts).toEqual([entreves.name]);
  expect(await clickOn(page, entreves)).toEqual([entreves.id]);
});

test('from afar, grey points have a thinner edge than coloured ones and leave more of the ground free', async ({ page }) => {
  // On a wide screen the points of so few names are never that small.
  await page.setViewportSize({ width: 390, height: 844 });
  await openMapAlone(page);
  // All but one at the same place: only their number makes the points small.
  const others = Array.from({ length: 2000 }, (_, at) => ({ ...fixed('·', 700, 200), id: `${at}` }));
  const photoWith = async (...more: ShownName[]) => {
    await show(page, [...others, ...more]);
    return photograph(page, 'canvas.map');
  };
  const empty = await photoWith();
  const covered = async (colour: string) => differentPixels(empty, await photoWith({ ...aosta, colour }));
  const [thin, wide] = [await covered(grey), await covered('#55555d')];
  expect(thin).toBeGreaterThan(5);
  expect(thin / wide).toBeLessThan(0.75);
});

test('the points come back after the browser drops the map, also those given meanwhile', async ({ page }) => {
  await openMapAlone(page);
  const step = Math.floor(names.length / 59);
  const some = names.filter((_, at) => at % step === 0).slice(0, 59).map((name) => ({ ...name, colour: green }));
  expect(some).toHaveLength(59);
  const other = { ...entreves, colour: magenta };
  const photo = () => photograph(page, 'canvas.map');

  await show(page, some, some[30]);
  const before = await photo();
  const labels = await labelsOf(page);
  expect((await spotOf(page, green)).pixels).toBeGreaterThan(59);

  await lose(page);
  await restore(page);
  expect(await differentPixels(before, await photo())).toBe(0);
  expect(await labelsOf(page)).toEqual(labels);

  await fly(page, behindTheMountain);
  await show(page, [other], other);
  const expected = await photo();
  expect((await spotOf(page, magenta)).pixels).toBeGreaterThan(0);
  await show(page, some);
  await lose(page);
  await show(page, [other], other);
  await restore(page);
  expect(await differentPixels(expected, await photo())).toBe(0);
});

/** The boxes of what the page lays over the map. */
const coversOf = (page: Page) =>
  page
    .locator('main .glass, main .map-credit, main .filter-row')
    .evaluateAll((all) => all.map((element) => element.getBoundingClientRect().toJSON() as Box));

test('the page of the map shows the names of the dataset, clear of what lies over the map', async ({ page }) => {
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

test.describe('with motion', () => {
  test.use({ contextOptions: { reducedMotion: 'no-preference' } });

  test('names keep clear of a card, of the results of a search and of the filter that open over them', async ({ page }) => {
    await page.goto(address);
    await expectMap(page);
    const under = async () => {
      const [labels, covers] = [await labelsOf(page), await coversOf(page)];
      return labels.filter((label) => covers.some((box) => isOver(label, box))).map(({ text }) => text);
    };
    const expectNames = () => expect.poll(async () => (await labelsOf(page)).length).toBeGreaterThan(5);
    await expectNames();

    const { search, filter, close } = it.names;
    const field = page.getByRole('combobox', { name: search.label, exact: true });
    await field.fill('mont');
    await expect(page.getByRole('option').first()).toBeVisible();
    await expect.poll(under, 'names under the results').toEqual([]);

    // It has no point, so that no name has to stand there whatever lies over it.
    const lost = namesFile.name[namesFile.x.indexOf(null)]!;
    await field.fill(lost);
    await page.getByRole('option').filter({ has: page.getByText(lost, { exact: true }) }).first().click();
    const card = page.locator('main .card');
    await expect(card.locator('.card-text').first()).toBeVisible();
    await card.evaluate((card) => Promise.all(card.getAnimations().map(({ finished }) => finished)));
    await expect.poll(under, 'names under the card').toEqual([]);

    await card.getByRole('button', { name: close, exact: true }).click();
    await page.getByRole('main').getByRole('button', { name: filter.open }).click();
    await expect(page.getByRole('dialog', { name: filter.title, exact: true })).toBeVisible();
    await expect.poll(under, 'names under the panel of the filter').toEqual([]);

    await page.keyboard.press('Escape');
    await expectNames();
  });
});

test('the card does not cut the name that it explains', async ({ page }) => {
  await withoutTransitions(page);
  await followFrames(page);
  await page.goto(address);
  await expectMap(page);
  const card = page.locator('main .card');
  // Points all over the map, so that some lie under the card and some beside it.
  const some = names.filter((_, at) => at % 150 === 0);
  let written = 0;
  for (const { id, name } of some) {
    await page.evaluate((id) => (location.hash = `nom=${id}`), id);
    await expect(page.locator('main').getByRole('region', { name, exact: true })).toBeVisible();
    await expect(card.locator('.card-text').first()).toBeVisible();
    await settle(page);
    const covers = await coversOf(page);
    const own = (await labelsOf(page)).filter(({ text }) => text === name);
    written += own.length;
    expect(own.filter((label) => covers.some((box) => isOver(label, box))), name).toEqual([]);
  }
  expect(written).toBeGreaterThan(0);
});

/** Gives the page only these names, in the form of the real file. */
const serve = (page: Page, rows: { name: string; x: number | null; y: number | null; height?: number; kind?: string }[]) =>
  page.route('**/data/names.json', (route) => {
    const json = {
      ...firstNames(rows.length),
      id: rows.map(({ name }) => name),
      name: rows.map(({ name }) => name),
      x: rows.map(({ x }) => x),
      y: rows.map(({ y }) => y),
      height: rows.map(({ height }) => height ?? 0),
      exactKind: rows.map(({ kind }) => namesFile.words.exactKind.indexOf(kind ?? 'hamlet')),
    };
    return route.fulfill({ json });
  });

test('the best known places are written first, then municipalities, then the highest peaks', async ({ page }) => {
  await withoutTransitions(page);
  await followFrames(page);
  // Of two names at one place, the first one takes the right side of the point.
  const [west, middle, east] = [{ x: 180, y: 330 }, { x: 420, y: 480 }, { x: 640, y: 240 }];
  await serve(page, [
    { name: 'Comune', kind: 'municipality', ...west },
    { name: 'Grivola', kind: 'peak', height: 3945, ...west },
    { name: 'Alta', kind: 'peak', height: 4800, ...middle },
    { name: 'Paese', kind: 'municipality', ...middle },
    { name: 'Bassa', kind: 'peak', height: 1200, ...east },
    { name: 'Cima', kind: 'peak', height: 3000, ...east },
  ]);
  await page.goto(address);
  await expectMap(page);
  await expect.poll(async () => (await labelsOf(page)).length).toBe(6);
  await settle(page);
  const labels = await labelsOf(page);
  const leftOf = (name: string) => labels.find(({ text }) => text === name)!.left;
  for (const [first, second] of [['Grivola', 'Comune'], ['Paese', 'Alta'], ['Cima', 'Bassa']] as const) {
    expect(leftOf(first), `${first} before ${second}`).toBeGreaterThan(leftOf(second));
  }
});

test('names that do not load have a message of their own, beside the map', async ({ page }) => {
  await page.route('**/data/names.json', (route) => route.abort());
  await page.goto(address);
  await expect(page.getByRole('alert')).toHaveText(it.names.failed);
  await expectMap(page);
});

test('a click on the page of the map marks the name', async ({ page }) => {
  await withoutTransitions(page);
  await followFrames(page);
  await serve(page, [aosta, { name: 'Nowhere', x: null, y: null }]);
  await page.goto(address);
  await expectMap(page);
  await expect.poll(() => textsOf(page)).toEqual([aosta.name]);
  await settle(page);

  const before = await photograph(page, 'canvas.map');
  const [x, y] = await placeOf(page, aosta);
  const { x: left, y: top } = (await canvasOf(page).boundingBox())!;
  await page.mouse.click(left + x, top + y);
  await expect
    .poll(async () => differentPixels(before, await photograph(page, 'canvas.map')), 'pixels that differ')
    .toBeGreaterThan(20);
  expect(await textsOf(page)).toEqual([aosta.name]);
});

test('the names look the same where the system sets the colours', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'it has no such setting');
  await withoutTransitions(page);
  await followFrames(page);
  await serve(page, [aosta]);
  await page.goto(address);
  await expectMap(page);
  await expect.poll(() => textsOf(page)).toEqual([aosta.name]);
  await settle(page);

  const clip = (await page.locator('.map-labels > *').boundingBox())!;
  const photo = async () => `data:image/png;base64,${(await page.screenshot({ clip, scale: 'css' })).toString('base64')}`;
  const usual = await photo();
  await page.emulateMedia({ forcedColors: 'active', colorScheme: 'dark' });
  expect(await differentPixels(usual, await photo())).toBe(0);
});
