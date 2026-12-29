import { test, type Page } from '@playwright/test';
import { buildCut } from '../../src/map/cut';
import it from '../../src/texts/it.json' with { type: 'json' };
import { azimuthOf, bestDirectionAt, outlineSeen } from './cut';
import { address, canvasOf, expect, expectMap, firstNames, measure, namesFile, patience, photograph, withoutTransitions } from './map';
import { followFrames, lose, matrixOf, paintGround, sentOf, settle, spotsOf, surface, type KeptWindow } from './map-alone';

test.describe.configure({ timeout: 4 * patience });
// The camera then takes its new place at once.
test.use({ contextOptions: { reducedMotion: 'reduce' }, actionTimeout: patience });

const { card: words, cut, map: mapWords } = it.names;

const file = namesFile as typeof namesFile & { height: number[]; words: Record<'status' | 'themes' | 'kind', string[]> };
/**
 * In place of the first names of the file, whatever a release has. Those with ground differ, so that no name can show
 * what belongs to another.
 */
const made = [
  { name: 'Located', x: 86.6, y: 230.5, height: 1500 },
  { name: 'Approximate', x: 500, y: 300, height: 2345, status: 'approximate' },
  // 0 stands for a missing height.
  { name: 'Low', x: 300, y: 300, height: 0 },
  // North of the border.
  { name: 'Outside', x: 363.5, y: 42.2, height: 0 },
  { name: 'Nowhere', x: null, y: null, height: 0 },
  { name: 'Stream', x: 396.7, y: 219.7, height: 1173, kind: 'water' },
  // Mont Blanc, with the highest wall.
  { name: 'Summit', x: 58.4, y: 181.2, height: 4806 },
].map((name, at) => ({ status: 'located', kind: 'mountain', ...name, id: file.id[at]! }));
type Name = (typeof made)[number];
const [located, approximate, withoutHeight, withoutGround, withoutPosition, stream, summit] = made as [
  Name, Name, Name, Name, Name, Name, Name,
];

/** The names file with the made names alone: the point of another one beside the wall would count as light. */
const madeFile = {
  ...firstNames(made.length),
  name: made.map(({ name }) => name),
  x: made.map(({ x }) => x),
  y: made.map(({ y }) => y),
  height: made.map(({ height }) => height),
  status: made.map(({ status }) => file.words.status.indexOf(status)),
  kind: made.map(({ kind }) => file.words.kind.indexOf(kind)),
};

const placeOf = ({ x, y }: Name) => ({ x: x!, y: y! });

const cardOf = (page: Page, { name }: Name) => page.getByRole('main').getByRole('region', { name, exact: true });
const sliderOf = (page: Page) => page.getByRole('main').getByRole('slider', { name: cut.turn, exact: true });
const directionOf = async (page: Page) => (Number(await sliderOf(page).inputValue()) * Math.PI) / 180;
/** The buttons that go over to another view of the card. */
const viewsOf = (page: Page, name: Name) =>
  cardOf(page, name).getByRole('group', { name: words.views.label, exact: true }).getByRole('button', { includeHidden: true });
const chooseView = (page: Page, name: Name, view: 'explanation' | 'cut') =>
  cardOf(page, name).getByText(words.views[view], { exact: true }).click();

/** Opens the page with this name, and the filter when one is given. */
async function open(page: Page, name: Name, filter = '') {
  await withoutTransitions(page);
  await followFrames(page);
  await paintGround(page, '#000');
  await page.route('**/data/names.json', (route) => route.fulfill({ json: madeFile }));
  await page.goto(`${address}#nom=${name.id}${filter}`);
}

/** Opens the page with this name, and then the view with the cut. */
async function openCutView(page: Page, name: Name, filter?: string) {
  await open(page, name, filter);
  await expectMap(page);
  await chooseView(page, name, 'cut');
  await expect(sliderOf(page)).toBeVisible();
  return cardOf(page, name);
}

const expectWall = (page: Page, name = located) =>
  expect.poll(async () => outlineSeen(page, placeOf(name), await directionOf(page))).toBeGreaterThanOrEqual(0.8);

/** Waits until the whole wall is on the free part of the map, under nothing that the page lays over it, and large. */
const expectWholeWall = (page: Page, least = 0.25, name = located) =>
  expect(async () => {
    await settle(page);
    const spots = await spotsOf(page, buildCut(surface, placeOf(name), await directionOf(page)).edges);
    const seen = await canvasOf(page).evaluate((canvas, spots) => {
      const { x, y, width } = canvas.getBoundingClientRect();
      const isFree = ([right, down]: (typeof spots)[number]) => document.elementFromPoint(x + right, y + down) === canvas;
      const across = spots.map(([right]) => right);
      return { hidden: spots.filter((spot) => !isFree(spot)).length, share: (Math.max(...across) - Math.min(...across)) / width };
    }, spots);
    expect(seen.hidden, 'corners out of view').toBe(0);
    expect(seen.share, 'of the width of the map').toBeGreaterThan(least);
  }).toPass({ timeout: patience });

/** The way between two directions, in radians. */
const between = (one: number, other: number) => Math.abs(Math.atan2(Math.sin(one - other), Math.cos(one - other)));

const height = (metres: number) => {
  const [before, after] = cut.height.split('{height}') as [string, string];
  // Some languages put a point or a narrow space into thousands.
  const digits = String(metres).replace(/^(\d)(\d{3})$/, '$1\\D?$2');
  return new RegExp(`^${before}${digits}${after.replaceAll('.', '\\.')}$`);
};

for (const name of [located, approximate]) {
  test(`the cut opens for a name whose position is ${name.status}`, async ({ page }) => {
    const card = await openCutView(page, name);

    await expectWall(page, name);
    expect(Math.abs(Math.sin((await directionOf(page)) - bestDirectionAt(placeOf(name)))), 'the best direction').toBeLessThan(0.02);
    await expect(card.getByText(height(name.height))).toBeVisible();
    const note = page.getByText(cut.approximate, { exact: true });
    if (name.status === 'approximate') await expect(note).toBeVisible();
    else await expect(note).toHaveCount(0);

    await chooseView(page, name, 'explanation');
    await expect(sliderOf(page)).toHaveCount(0);
    await expect(note).toHaveCount(0);
  });
}

test('the slider turns the cut by keyboard, with the camera, and says its value', async ({ page }) => {
  await openCutView(page, located);
  await expectWall(page);
  const slider = sliderOf(page);
  const saysValue = async () => expect(slider).toHaveAttribute('aria-valuetext', `${await slider.inputValue()}°`);
  await saysValue();
  expect(between(await azimuthOf(page), await directionOf(page))).toBeLessThan(0.02);

  await slider.focus();
  const [start, sent] = [await directionOf(page), await sentOf(page)];
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => directionOf(page)).not.toBe(start);
  await settle(page);
  expect(await sentOf(page), 'sent for one step').toBeGreaterThan(sent);
  await saysValue();

  for (let step = 0; step < 20; step++) await page.keyboard.press('ArrowRight');
  await saysValue();
  // Before the photo, which hides the slider and so takes the focus away.
  await expect(slider).toBeFocused();
  await expectWall(page);
  // The wall goes on facing the visitor.
  expect(between(await azimuthOf(page), await directionOf(page))).toBeLessThan(0.02);

  // All the way round.
  for (const [key, end] of [['Home', '-180'], ['End', '180']] as const) {
    await slider.press(key);
    await expect(slider).toHaveValue(end);
  }
});

test('the ground closes when the visitor goes back to the explanation', async ({ page }) => {
  await openCutView(page, located);
  await expectWall(page);
  const direction = await directionOf(page);
  await chooseView(page, located, 'explanation');
  await expect.poll(() => outlineSeen(page, placeOf(located), direction)).toBe(0);
});

test('beside a cut the river is grey, so that the only red line is the profile', async ({ page }) => {
  await open(page, located);
  await paintGround(page, '#000', '#fff');
  await page.reload();
  await expectMap(page);
  const redShare = async () => measure(await photograph(page, 'canvas.map')).then(({ red }) => red);
  await expect.poll(redShare, 'before').toBeGreaterThan(0.05);
  await chooseView(page, located, 'cut');
  await expect.poll(redShare, 'beside the cut').toBeLessThan(0.01);
  await chooseView(page, located, 'explanation');
  await expect.poll(redShare, 'after').toBeGreaterThan(0.05);
});

test('a missing height and that of a water are left out', async ({ page }) => {
  // Most waters flow through many heights.
  for (const name of [withoutHeight, stream]) {
    const card = await openCutView(page, name);
    await expect(card.getByText(cut.height.replace('{height}', '').trim())).toHaveCount(0);
    await page.goto('about:blank');
  }
});

test('the whole wall is in the free part of the map', async ({ page }) => {
  await openCutView(page, located);
  await expectWholeWall(page);
  // A phone on its side has little room beside the card.
  await page.setViewportSize({ width: 844, height: 390 });
  await expectWholeWall(page, 0.1);
});

test('on a small phone a high wall is large all the same, and the slider shows', async ({ page }) => {
  test.skip(page.viewportSize()!.width > 860, 'sets a size of phones');
  await page.setViewportSize({ width: 320, height: 568 });
  await openCutView(page, summit);
  await expectWholeWall(page, 0.3, summit);
  // The whole slider shows, none of it under the credit.
  const isFree = (slider: Element) => {
    const { left, right, top, bottom } = slider.getBoundingClientRect();
    return [top + 1, bottom - 1].every((y) => document.elementFromPoint((left + right) / 2, y) === slider);
  };
  expect(await sliderOf(page).evaluate(isFree)).toBe(true);

  // Above it the views, from which the visitor goes on, and then to the beginning.
  const views = viewsOf(page, summit);
  for (const view of await views.all()) expect(await view.evaluate(isFree)).toBe(true);
  const content = page.locator('.card-content');
  await content.evaluate((content) => (content.scrollTop = 20));
  await views.first().focus();
  await page.keyboard.press('Enter');
  await expect(sliderOf(page)).toHaveCount(0);
  expect(await content.evaluate((content) => content.scrollTop)).toBe(0);
});

test.describe('with a finger', () => {
  test.use({ hasTouch: true });

  test('the slider turns the cut, and scrolling the card over it does not', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium' || page.viewportSize()!.width > 860, 'needs the touches of Chromium, and a card that scrolls');
    await page.setViewportSize({ width: 320, height: 568 });
    await openCutView(page, located);
    await settle(page);
    const session = await page.context().newCDPSession(page);
    const card = page.locator('.card-content');
    const scrolled = () => card.evaluate((element) => element.scrollTop);
    /** Draws a finger over the slider from this share of its width, so many pixels to the right and down. */
    const draw = async (from: number, right: number, down: number) => {
      const { x, y, width, height } = (await sliderOf(page).boundingBox())!;
      const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', touchPoints: { x: number; y: number }[]) =>
        session.send('Input.dispatchTouchEvent', { type, touchPoints });
      const at = (part: number) => [{ x: x + width * from + right * part, y: y + height / 2 + down * part }];
      await touch('touchStart', at(0));
      for (let step = 1; step <= 10; step++) await touch('touchMove', at(step / 10));
      await touch('touchEnd', []);
      await settle(page);
    };
    const [value, top] = [await sliderOf(page).inputValue(), await scrolled()];
    for (const from of [0.1, 0.9]) {
      await card.evaluate((element, top) => (element.scrollTop = top), top);
      await draw(from, 0, 100);
      await expect.poll(scrolled, 'the card').toBeLessThan(top);
      await expect(sliderOf(page)).toHaveValue(value);
      expect(between(await azimuthOf(page), await directionOf(page))).toBeLessThan(0.02);
    }
    await card.evaluate((element, top) => (element.scrollTop = top), top);
    await draw(0.5, 60, 0);
    await expect(sliderOf(page)).not.toHaveValue(value);
    await expectWall(page);
  });
});

const isPressed = (page: Page, name: Name, view: 'explanation' | 'cut') =>
  expect(viewsOf(page, name).getByText(words.views[view], { exact: true })).toHaveAttribute('aria-pressed', 'true');

test('the cut is there again after another name and "back", and after a reload', async ({ page }) => {
  await openCutView(page, located);
  await expectWall(page);
  const search = page.getByRole('combobox', { name: it.names.search.label, exact: true });
  await search.fill(approximate.name);
  await search.press('Enter');
  await isPressed(page, approximate, 'explanation');
  await expect(sliderOf(page)).toHaveCount(0);

  // From one cut straight to another.
  await chooseView(page, approximate, 'cut');
  await expectWall(page, approximate);
  await page.goBack();
  await isPressed(page, located, 'cut');
  await expectWall(page);
  await page.reload();
  await isPressed(page, located, 'cut');
  await expectWall(page);
});

test('a cut in the history of a name that has none any more ends in the explanation, with the reason', async ({ page }) => {
  await openCutView(page, located);
  await expectWall(page);
  // A later release moves the name to the other side of the border.
  const [x, y] = [[...madeFile.x], [...madeFile.y]];
  [x[0], y[0]] = [withoutGround.x, withoutGround.y];
  await page.route('**/data/names.json', (route) => route.fulfill({ json: { ...madeFile, x, y } }));
  await page.reload();
  await expectMap(page);
  await isPressed(page, located, 'explanation');
  await expect(viewsOf(page, located)).toHaveText([words.views.explanation, words.views.related]);
  await expect(cardOf(page, located).getByText(cut.outside, { exact: true })).toBeVisible();
});

test('the whole wall is in the free part of the map also with a long sentence', async ({ page }) => {
  // The sentence, the card and the wall hardly fit; on a phone the sentence gives way.
  const isWide = page.viewportSize()!.width > 860;
  if (isWide) await page.setViewportSize({ width: 1000, height: 700 });
  await page.addInitScript(() => localStorage.setItem('filter-form', 'sentence'));
  const themes = ['building_or_settlement', 'landform', 'agriculture_or_pasture', 'craft_or_activity', 'older_place_name'];
  const filter = [...themes.map((theme) => ['theme', theme]), ...['locality_or_area', 'farmland_and_woods', 'settlement'].map((kind) => ['kind', kind])];
  await openCutView(page, located, `&${new URLSearchParams(filter)}`);
  await expect(page.locator('.sentence')).toBeVisible({ visible: isWide });
  await expectWholeWall(page);
});

test('after the loss of the map for good, the explanation takes the place of the cut', async ({ page }) => {
  await openCutView(page, located);
  await settle(page);
  await lose(page);
  await page.evaluate(() => {
    WebGL2RenderingContext.prototype.createProgram = () => {
      throw new Error('No program.');
    };
    (window as unknown as KeptWindow).kept.loss.restoreContext();
  });
  await expect(sliderOf(page)).toHaveCount(0);
  await expect(viewsOf(page, located)).toHaveText([words.views.explanation, words.views.related]);
  await expect(viewsOf(page, located).first()).toHaveAttribute('aria-pressed', 'true');
});

for (const [what, name] of [['ground', withoutGround], ['a position', withoutPosition]] as const) {
  test(`a name without ${what} has no cut`, async ({ page }) => {
    await open(page, name);
    await expectMap(page);
    await settle(page);
    await expect(viewsOf(page, name)).toHaveText([words.views.explanation, words.views.related]);
  });
}

test('without a map there is no cut', async ({ page }) => {
  await page.route('**/data/heights.bin', (route) => route.abort());
  await open(page, located);
  await expect(page.getByText(mapWords.failed)).toBeVisible();
  await expect(viewsOf(page, located)).toHaveText([words.views.explanation, words.views.related]);
});

test.describe('with motion', () => {
  test.use({ contextOptions: { reducedMotion: 'no-preference' } });

  test('a step of the slider during the flight to the wall does not stop the camera on its way', async ({ page }) => {
    await open(page, located);
    await expectMap(page);
    await settle(page);
    // The time of the page stands still, or a slow machine would arrive before the key is pressed.
    await page.clock.install();
    await page.clock.pauseAt(Date.now() + 60_000);
    const start = await matrixOf(page);
    await chooseView(page, located, 'cut');
    await expect(sliderOf(page)).toBeVisible();
    // The flight begins when the page hears of the size of the map, and an observer that comes later hears of it after.
    await page.evaluate(() => new Promise((resolve) => new ResizeObserver(resolve).observe(document.querySelector('canvas.map')!)));
    await page.clock.fastForward(200);
    expect(await matrixOf(page), 'on its way').not.toEqual(start);
    await sliderOf(page).press('ArrowRight');
    await page.clock.resume();
    await expectWholeWall(page);
    expect(between(await azimuthOf(page), await directionOf(page))).toBeLessThan(0.02);
  });
});
