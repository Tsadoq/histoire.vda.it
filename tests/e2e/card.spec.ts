import { test, type Page } from '@playwright/test';
import it from '../../src/texts/it.json' with { type: 'json' };
import { cardOf, nameOf, realPlace } from '../component/card';
import { address, canvasOf, expect, expectMap, patience } from '../component/map';

test.describe.configure({ timeout: 4 * patience });
// The camera then takes its new place at once.
test.use({ contextOptions: { reducedMotion: 'reduce' } });

const fieldOf = (page: Page) => page.getByRole('combobox', { name: it.names.search.label, exact: true });
const resultOf = (page: Page, id: string) =>
  page.getByRole('option').filter({ has: page.getByText(nameOf(id), { exact: true }) }).first();

test('each Escape closes one thing: the search, then the filter, then the card', async ({ page }) => {
  test.skip(page.viewportSize()!.width <= 860, 'the same at every width');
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
