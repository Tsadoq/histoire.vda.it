import { expect, test, type Page } from '@playwright/test';
import { counted } from '../../src/number';
import { tabTo } from '../component/keyboard';
import { address, expectMap, patience } from '../component/map';
import { lettersOf, names, openerOf, openName, panelOf, rowAt, rowsOf, texts, withoutWebGL2 } from '../component/name-list';

const { map, filter } = texts.it.names;

const credit = (page: Page) => page.getByRole('link', { name: '© OpenStreetMap', exact: true });

/** Opens the name in focus, and gives it once the address has its id. */
async function openFocused(page: Page) {
  const name = (await page.locator(':focus').innerText()).split('\n')[0]!.trim();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#nom=/);
  expect(names.name[names.id.indexOf(openName(page)!)]).toBe(name);
  return name;
}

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
  await openFocused(page);
});

test('without WebGL2 the list is open, and the keyboard opens a name', async ({ page }) => {
  await withoutWebGL2(page);
  await page.goto(address);
  await expect(panelOf(page)).toBeVisible();
  await expect(rowAt(page, 1)).toBeVisible();
  await expect(page.locator('body')).toBeFocused();
  // A trial does all the checks of a click, such as what lies on top, without the click.
  await page.getByText(map.notAvailable, { exact: true }).click({ trial: true });

  await tabTo(page, lettersOf(page).last());
  await page.keyboard.press('Enter');
  await expect(rowsOf(page).locator(':focus')).toHaveCount(1);
  await page.keyboard.press('ArrowUp');
  await openFocused(page);
});

test('without WebGL2 the open list leaves the credit in reach', async ({ page }) => {
  await withoutWebGL2(page);
  await page.goto(address);
  await expect(rowAt(page, 1)).toBeVisible();
  await tabTo(page, credit(page));
  await credit(page).click({ trial: true });
});

test('a name from the list opens its card, and closing it returns the focus to the name', async ({ page }) => {
  await withoutWebGL2(page);
  await page.goto(address);
  await lettersOf(page).last().click();
  await expect(rowsOf(page).locator(':focus')).toHaveCount(1);
  const row = page.locator(':focus');
  const position = await rowsOf(page).filter({ has: row }).getAttribute('aria-posinset');
  const name = await openFocused(page);

  const card = page.getByRole('main').getByRole('region', { name });
  await expect(card).toBeVisible();
  await card.getByRole('button', { name: texts.it.names.close, exact: true }).click();
  await expect(card).toHaveCount(0);
  await expect(rowAt(page, Number(position))).toBeFocused();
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

for (const size of [undefined, { width: 360, height: 640 }]) {
  test(`the open list leaves the map and the frame in reach${size ? ` at ${size.width}x${size.height}` : ''}`, async ({ page }) => {
    test.setTimeout(4 * patience);
    const isWide = page.viewportSize()!.width > 860;
    test.skip(!!size && isWide, 'a size of phones');
    if (size) await page.setViewportSize(size);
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
      ...(isWide ? [credit(page)] : []),
    ];
    for (const target of reach) await target.click({ trial: true, timeout: patience });
  });
}
