import { readFileSync } from 'node:fs';
import { test, type Page } from '@playwright/test';
import { metre } from '../../src/map/view';
import fr from '../../src/texts/fr.json' with { type: 'json' };
import it from '../../src/texts/it.json' with { type: 'json' };
import { cardOf, explanationOf, factOf, nameOf, realPlace } from '../component/card';
import { address, canvasOf, expect, expectMap, patience } from '../component/map';

test.describe.configure({ timeout: 4 * patience });
// The camera then takes its new place at once.
test.use({ contextOptions: { reducedMotion: 'reduce' } });

const names: { id: string[]; x: number[]; y: number[]; height: number[] } = JSON.parse(
  readFileSync(new URL('../../public/data/names.json', import.meta.url), 'utf8'),
);

/** Keeps the last matrix that the map drew with, from map units to the screen. */
const followCamera = (page: Page) =>
  page.addInitScript(() => {
    const { uniformMatrix4fv } = WebGL2RenderingContext.prototype;
    WebGL2RenderingContext.prototype.uniformMatrix4fv = function (at, transpose, matrix, ...rest) {
      Object.assign(window, { matrix: [...matrix] });
      uniformMatrix4fv.call(this, at, transpose, matrix, ...rest);
    };
  });

/** Where the point of a place stands in the window. */
async function placeOf(page: Page, id: string) {
  const matrix = await page.evaluate(async () => {
    // Two frames, so that the last movement is drawn.
    for (let frame = 0; frame < 2; frame++) await new Promise(requestAnimationFrame);
    return (window as unknown as { matrix: number[] }).matrix;
  });
  const { x: left, y: top, width, height } = (await canvasOf(page).boundingBox())!;
  const at = names.id.indexOf(id);
  const point = [names.x[at]!, names.height[at]! * metre, names.y[at]!, 1];
  const row = (r: number) => point.reduce((sum, value, column) => sum + value * matrix[column * 4 + r]!, 0);
  return {
    x: left + ((row(0) / row(3) + 1) / 2) * width,
    y: top + ((1 - row(1) / row(3)) / 2) * height,
  };
}

test('a click on the point of Pont-Saint-Martin opens its card, and the back button closes it', async ({ page }) => {
  await followCamera(page);
  await page.goto(address);
  await expectMap(page);

  // Al Guèt lies about 100 m from it, so the two points are one until the map is close.
  const [bridge, neighbour] = ['vda-01474', names.id[nearestTo('vda-01474')]!];
  await expect(async () => {
    const [at, other] = [await placeOf(page, bridge), await placeOf(page, neighbour)];
    await page.mouse.move(at.x, at.y);
    if (Math.hypot(at.x - other.x, at.y - other.y) < 18) await page.mouse.wheel(0, -400);
    expect(Math.hypot(at.x - other.x, at.y - other.y)).toBeGreaterThanOrEqual(18);
  }).toPass({ timeout: patience });
  const { x, y } = await placeOf(page, bridge);
  await page.mouse.click(x, y);

  await expect(cardOf(page, bridge)).toBeVisible();
  await expect(page).toHaveURL(`${address}#nom=${bridge}`);

  await page.goBack();
  await expect(cardOf(page, bridge)).toHaveCount(0);
  await expect(page).toHaveURL(address);
});

function nearestTo(id: string) {
  const from = names.id.indexOf(id);
  const distances = names.x.map((x, place) =>
    place === from || x === null ? Infinity : Math.hypot(x - names.x[from]!, names.y[place]! - names.y[from]!),
  );
  return distances.indexOf(Math.min(...distances));
}

test('a link with a name opens its card, in the language of the page', async ({ page }) => {
  const { id, kind } = realPlace;
  await page.goto(`/fr/noms-et-origines/#nom=${id}`);

  const card = cardOf(page, id);
  await expect(card).toContainText(explanationOf(id, 'fr').text);
  await expect(factOf(card, fr.names.kindLabel)).toHaveText(fr.kinds[kind].name);
  await card.getByRole('button', { name: fr.names.close, exact: true }).click();
  await expect(card).toHaveCount(0);
  await expect(page).toHaveURL('/fr/noms-et-origines/');
});

const fieldOf = (page: Page) => page.getByRole('combobox', { name: it.names.search.label, exact: true });
const resultOf = (page: Page, id: string) =>
  page.getByRole('option').filter({ has: page.getByText(nameOf(id), { exact: true }) }).first();

test('each Escape closes one thing: the search, then the filter, then the card', async ({ page }) => {
  await page.goto(`${address}#nom=${realPlace.id}`);
  const card = cardOf(page, realPlace.id);
  await expect(card).toBeVisible();
  const { filter } = it.names;
  await page.getByRole('main').getByRole('button', { name: filter.open }).click();
  const panel = page.getByRole('dialog', { name: filter.title, exact: true });
  await expect(panel).toBeVisible();
  await fieldOf(page).fill(nameOf(realPlace.id));
  await expect(resultOf(page, realPlace.id)).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(page.getByRole('option')).toHaveCount(0);
  await expect(fieldOf(page)).toHaveValue(nameOf(realPlace.id));
  await page.keyboard.press('Escape');
  await expect(fieldOf(page)).toHaveValue('');
  await expect(panel).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(card).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(card).toHaveCount(0);
});

test.describe('on a phone', () => {
  test.skip(({ viewport }) => viewport!.width > 860, 'taps');
  test.use({ hasTouch: true, isMobile: true });

  test('a tap on a result and then the back button leave no ring around the map', async ({ page }) => {
    await page.goto(address);
    await expectMap(page);
    await fieldOf(page).tap();
    await fieldOf(page).fill(nameOf(realPlace.id));
    await resultOf(page, realPlace.id).tap();
    await expect(page.locator('main .card')).toBeVisible();

    await page.goBack();
    await expect(page.locator('main .card')).toHaveCount(0);
    await expect(canvasOf(page)).not.toBeFocused();
    await expect(page.locator('.map-focus')).toHaveCSS('outline-style', 'none');
  });
});
