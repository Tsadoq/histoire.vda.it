import { test, type Page } from '@playwright/test';
import { buildCut } from '../../src/map/cut';
import it from '../../src/texts/it.json' with { type: 'json' };
import { azimuthOf, bestDirectionAt, outlineSeen } from './cut';
import { address, canvasOf, expect, expectMap, firstNames, namesFile, patience, withoutTransitions } from './map';
import { followFrames, paintGround, sentOf, settle, spotsOf, surface } from './map-alone';

test.describe.configure({ timeout: 4 * patience });
// The camera then takes its new place at once.
test.use({ contextOptions: { reducedMotion: 'reduce' }, actionTimeout: patience });

const { card: words, cut } = it.names;

const file = namesFile as typeof namesFile & { height: number[]; words: Record<'status' | 'themes' | 'kind', string[]> };
/** In place of the first names of the file, whatever a release has. They differ, so that none can show what belongs to another. */
const made = [
  { name: 'Located', x: 86.6, y: 230.5, height: 1500 },
  { name: 'Approximate', x: 500, y: 300, height: 2345, status: 'approximate' },
].map((name, at) => ({ status: 'located', ...name, id: file.id[at]! }));
type Name = (typeof made)[number];
const [located, approximate] = made as [Name, Name];

/** The names file with the made names alone: the point of another one beside the wall would count as light. */
const madeFile = {
  ...firstNames(made.length),
  name: made.map(({ name }) => name),
  x: made.map(({ x }) => x),
  y: made.map(({ y }) => y),
  height: made.map(({ height }) => height),
  status: made.map(({ status }) => file.words.status.indexOf(status)),
  kind: made.map(() => file.words.kind.indexOf('mountain')),
};

const placeOf = ({ x, y }: Name) => ({ x, y });

const cardOf = (page: Page, { name }: Name) => page.getByRole('main').getByRole('region', { name, exact: true });
const sliderOf = (page: Page) => page.getByRole('main').getByRole('slider', { name: cut.turn, exact: true });
const directionOf = async (page: Page) => (Number(await sliderOf(page).inputValue()) * Math.PI) / 180;
const chooseView = (page: Page, name: Name, view: 'explanation' | 'cut') =>
  cardOf(page, name).getByText(words.views[view], { exact: true }).click();

/** Opens the page with this name, and then the view with the cut. */
async function openCutView(page: Page, name: Name) {
  await withoutTransitions(page);
  await followFrames(page);
  await paintGround(page, '#000');
  await page.route('**/data/names.json', (route) => route.fulfill({ json: madeFile }));
  await page.goto(`${address}#nom=${name.id}`);
  await expectMap(page);
  await chooseView(page, name, 'cut');
  await expect(sliderOf(page)).toBeVisible();
  return cardOf(page, name);
}

const expectWall = (page: Page, name = located) =>
  expect.poll(async () => outlineSeen(page, placeOf(name), await directionOf(page))).toBeGreaterThanOrEqual(0.8);

/** Waits until the whole wall is on the free part of the map, under nothing that the page lays over it, and large. */
const expectWholeWall = (page: Page, least = 0.25) =>
  expect(async () => {
    await settle(page);
    const spots = await spotsOf(page, buildCut(surface, placeOf(located), await directionOf(page)).edges);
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

const noteOf = (page: Page) => page.getByText(cut.approximate, { exact: true });

test('the cut of an approximate position opens with a note, and closes with the explanation', async ({ page }) => {
  const card = await openCutView(page, approximate);

  await expectWall(page, approximate);
  const direction = await directionOf(page);
  expect(Math.abs(Math.sin(direction - bestDirectionAt(placeOf(approximate)))), 'the best direction').toBeLessThan(0.02);
  await expect(card.getByText(height(approximate.height))).toBeVisible();
  await expect(noteOf(page)).toBeVisible();

  await chooseView(page, approximate, 'explanation');
  await expect(sliderOf(page)).toHaveCount(0);
  await expect(noteOf(page)).toHaveCount(0);
  await expect.poll(() => outlineSeen(page, placeOf(approximate), direction)).toBe(0);
});

test('the slider turns the cut by keyboard, with the camera, and says its value', async ({ page }) => {
  await openCutView(page, located);
  await expectWall(page);
  await expect(noteOf(page)).toHaveCount(0);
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

test('the whole wall is in the free part of the map', { tag: '@phone' }, async ({ page }) => {
  await openCutView(page, located);
  await expectWholeWall(page);
  // A phone on its side has little room beside the card.
  await page.setViewportSize({ width: 844, height: 390 });
  await expectWholeWall(page, 0.1);
});
