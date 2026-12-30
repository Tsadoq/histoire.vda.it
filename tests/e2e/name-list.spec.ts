import { expect, test } from '@playwright/test';
import { counted } from '../../src/number';
import { tabTo } from '../component/keyboard';
import { address, expectMap, patience } from '../component/map';
import { lettersOf, names, openerOf, openName, panelOf, rowAt, rowsOf, texts, withoutWebGL2 } from '../component/name-list';

const { map, filter } = texts.it.names;

test('the list has all the names of the release, and the keyboard reaches the last', async ({ page }) => {
  const { places } = await (await page.request.get('/data/release.json')).json();
  await page.goto(address);
  await expect(page.locator('astro-island[ssr]')).toHaveCount(0);
  // The start of the map can keep a busy machine from drawing anything else.
  await expect(openerOf(page)).toBeVisible({ timeout: patience });
  await tabTo(page, openerOf(page));
  await page.keyboard.press('Space');
  await expect(panelOf(page)).toContainText(counted('it', filter.count, places));

  await tabTo(page, rowsOf(page).getByRole('button'));
  await page.keyboard.press('End');
  await expect(rowAt(page, places)).toBeFocused();
  await expect(rowAt(page, places)).toBeInViewport({ ratio: 0.9 });
  const name = (await page.locator(':focus').innerText()).split('\n')[0]!.trim();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#nom=/);
  expect(names.name[names.id.indexOf(openName(page)!)]).toBe(name);
});

test('Escape closes the list and the card opened from it one after the other', async ({ page }) => {
  await withoutWebGL2(page);
  await page.goto(address);
  await rowAt(page, 3).click();
  const card = page.getByRole('main').getByRole('region');
  await expect(card).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(panelOf(page)).toHaveCount(0);
  await expect(card).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(card).toHaveCount(0);
});

test('the open list leaves the map and the frame in reach', async ({ page }) => {
  test.setTimeout(4 * patience);
  const own = page.viewportSize()!;
  const isWide = own.width > 860;
  await page.goto(address);
  await expectMap(page);
  await openerOf(page).click();
  await expect(rowAt(page, 1)).toBeVisible();

  const reach = [
    ...[map.closer, map.farther, map.wholeValley].map((name) => page.getByRole('button', { name, exact: true })),
    page.getByRole('link', { name: texts.it.frame.allPages, exact: true }),
    panelOf(page).getByRole('button', { name: texts.it.names.close, exact: true }),
    rowAt(page, 1),
    lettersOf(page).first(),
    lettersOf(page).last(),
    ...(isWide ? [page.getByRole('link', { name: '© OpenStreetMap', exact: true })] : []),
  ];
  for (const size of isWide ? [own] : [own, { width: 360, height: 640 }]) {
    await page.setViewportSize(size);
    for (const target of reach) await target.click({ trial: true, timeout: patience });
  }
});
