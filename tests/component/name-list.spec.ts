import { expect, test, type Page } from '@playwright/test';
import { counted } from '../../src/number';
import { tabTo } from './keyboard';
import {
  all,
  goTo,
  lettersOf,
  madeUp,
  names,
  openerOf,
  openName,
  openPage,
  panelOf,
  plain,
  readThrough,
  rowAt,
  rowsOf,
  rowText,
  showList,
  texts,
  withoutWebGL2,
} from './name-list';

const { close } = texts.it.names;

const madeUpAnimals = [0, 1, 2, 3, 4, 5, 6, 7];

test('the list says how many names it has, and gives each its commune and kind, in alphabetical order', async ({ page }) => {
  const { count, noMatch } = texts.fr.names.filter;
  const panel = panelOf(page, 'fr');
  await showList(page, { language: 'fr', from: madeUp });
  await expect(panel).toContainText(counted('fr', count, madeUp.id.length));

  await goTo(page, 'theme=animal');
  await expect(panel).toContainText(counted('fr', count, 8));
  await expect(rowsOf(page, 'fr')).toHaveCount(8);
  const rows = await rowsOf(page, 'fr').allInnerTexts();
  expect(rows.map((text) => text.split('\n')[0])).toEqual(['Arpe', 'Arpe', 'arpette', 'Écluse', 'école', 'Ecot', 'yon', 'Zouc']);
  expect(rows.map(plain).sort()).toEqual(madeUpAnimals.map((place) => rowText(place, 'fr', madeUp)).sort());

  await goTo(page, 'theme=water');
  await expect(panel).toContainText(noMatch);
  await expect(rowsOf(page, 'fr')).toHaveCount(0);
});

test('the keyboard goes through the list from one Tab stop, and opens the name in focus, which the list marks', async ({ page }) => {
  const last = madeUp.id.length;
  await showList(page, { from: madeUp });
  await tabTo(page, rowsOf(page).getByRole('button'));
  await expect(rowAt(page, 1)).toBeFocused();
  await expect(rowsOf(page).locator('[tabindex="0"], button:not([tabindex])')).toHaveCount(1);

  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(rowAt(page, 3)).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(rowAt(page, 2)).toBeFocused();
  const text = plain(await rowAt(page, 2).innerText());
  await page.keyboard.press('Enter');
  // The place above it has the same name.
  expect(rowText(madeUp.id.indexOf(openName(page)!), 'it', madeUp)).toBe(text);
  await expect(panelOf(page)).toBeVisible();
  await expect(rowsOf(page).locator('[aria-current]')).toHaveCount(1);
  await expect(rowAt(page, 2)).toHaveAttribute('aria-current', 'true');

  await page.keyboard.press('End');
  await expect(rowAt(page, last)).toBeFocused();
  await expect(rowAt(page, last)).toBeInViewport({ ratio: 0.9 });
  await page.keyboard.press('ArrowDown');
  await expect(rowAt(page, last)).toBeFocused();
  await page.keyboard.press('Home');
  await expect(rowAt(page, 1)).toBeFocused();
  await expect(rowAt(page, 1)).toBeInViewport({ ratio: 0.9 });
});

/** The positions of the rows that the visitor sees. */
const seen = (page: Page) =>
  rowsOf(page).evaluateAll((rows) =>
    rows
      .filter((row) => {
        const { left, top, width, height } = row.getBoundingClientRect();
        const topmost = document.elementFromPoint(left + width / 3, top + height / 2);
        return !!topmost && row.contains(topmost);
      })
      .map((row) => Number(row.ariaPosInSet)),
  );

/** Scrolls with the mouse, which moves no focus, until rows far down fill the list without a gap. */
async function scrollFar(page: Page) {
  const box = (await rowAt(page, 1).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, 30_000);
  await expect.soft(async () => {
    const positions = await seen(page);
    expect(positions.length).toBeGreaterThan(2);
    expect(positions[0]).toBeGreaterThan(200);
    expect(positions).toEqual(positions.map((_, at) => positions[0]! + at));
    // Some browsers glide for a while after the wheel has turned.
    await page.waitForTimeout(100);
    expect(await seen(page)).toEqual(positions);
  }).toPass({ timeout: 10_000 });
}

test('scrolling far away neither empties the list nor loses the focus, and a screen reader reaches every name in both directions', async ({ page, context }) => {
  test.setTimeout(120_000);
  // In a page of its own, and softly, so that a fault here does not hide those below.
  await test.step('scrolling far away neither empties the list nor loses the focus', async () => {
    const tab = await context.newPage();
    await showList(tab);
    await tabTo(tab, rowsOf(tab).getByRole('button'));
    await scrollFar(tab);

    await expect.soft(rowAt(tab, 1)).toBeFocused();
    await tab.keyboard.press('ArrowDown');
    await expect.soft(rowAt(tab, 2)).toBeFocused();
    await expect.soft(rowAt(tab, 2)).toBeInViewport({ ratio: 0.9 });
    await tab.close();
  });

  await test.step('a screen reader reaches every name in both directions, though few rows are built', async () => {
    await showList(page);
    await expect(rowsOf(page).first()).toBeVisible();

    const { heard, mostBuilt } = await readThrough(page, 'end');
    expect(heard.map(({ position }) => position)).toEqual(all.map((place) => place + 1));
    expect(new Set(heard.map(({ size }) => size))).toEqual(new Set([all.length]));
    expect(heard.map(({ text }) => plain(text)).sort()).toEqual(all.map((place) => rowText(place)).sort());
    expect(mostBuilt).toBeLessThan(150);

    const back = await readThrough(page, 'start');
    expect(back.heard.reverse()).toEqual(heard);
    expect(back.mostBuilt).toBeLessThan(150);

    // How spaces and signs inside a name count is left open, so only the first words are compared.
    const { compare } = new Intl.Collator('fr', { sensitivity: 'base' });
    const words = heard.map(({ text }) => text.replace(/[^\p{L}\p{M}].*/su, ''));
    expect(words.filter((word, at) => at > 0 && compare(words[at - 1]!, word) > 0)).toEqual([]);
  });
});

test('each letter leads to the first name that starts with it', { tag: '@phone' }, async ({ page }) => {
  await showList(page, { from: madeUp });
  await expect(lettersOf(page)).toHaveText(['A', 'E', 'P', 'Y', 'Z']);

  const last = madeUp.id.length;
  for (const [letter, position] of [['E', 4], ['Z', last], ['A', 1], ['Y', last - 1], ['P', 7]] as const) {
    await lettersOf(page).filter({ hasText: letter }).click();
    await expect(rowAt(page, position)).toBeFocused();
    await expect(rowAt(page, position)).toBeInViewport({ ratio: 0.9 });
  }

  // Without the names under P.
  await goTo(page, 'theme=animal');
  await expect(lettersOf(page)).toHaveText(['A', 'E', 'Y', 'Z']);
  await tabTo(page, lettersOf(page).filter({ hasText: 'Y' }));
  await page.keyboard.press('Enter');
  await expect(rowAt(page, 7)).toBeFocused();
});

test('Escape, the button that opened it and its cross close the list and return the focus', async ({ page }) => {
  await openPage(page);
  await expect(panelOf(page)).toBeHidden();
  await expect(openerOf(page)).toHaveAttribute('aria-expanded', 'false');
  for (const [way, shut] of [
    ['Escape', () => page.keyboard.press('Escape')],
    ['the button that opened it', () => openerOf(page).press('Enter')],
    ['its cross', () => panelOf(page).getByRole('button', { name: close, exact: true }).click()],
  ] as const) {
    await openerOf(page).press('Enter');
    await expect(panelOf(page)).toBeVisible();
    await expect(openerOf(page)).toHaveAttribute('aria-expanded', 'true');
    await tabTo(page, rowsOf(page).getByRole('button'));

    await shut();
    await expect(panelOf(page), way).toBeHidden();
    await expect(openerOf(page), way).toBeFocused();
    await expect(openerOf(page), way).toHaveAttribute('aria-expanded', 'false');
  }
});

test('without WebGL2 the open list and the message leave each other free', { tag: '@phone' }, async ({ page }) => {
  await withoutWebGL2(page);
  // The longest of the three messages.
  await page.goto('/fr/noms-et-origines/');
  const panel = panelOf(page, 'fr');
  const message = page.getByText(texts.fr.names.map.notAvailable, { exact: true });
  await expect(rowsOf(page, 'fr').first()).toBeVisible();

  await expect(message).toBeInViewport({ ratio: 1 });
  const [text, main, ...others] = await Promise.all(
    [message, page.getByRole('main'), panel, page.locator('.filter-line')].map(async (part) => (await part.boundingBox())!),
  );
  expect(text!.y + text!.height).toBeLessThanOrEqual(main!.y + main!.height);
  for (const { x, y, width, height } of others) {
    const isApart = text!.x >= x + width || text!.x + text!.width <= x || text!.y >= y + height || text!.y + text!.height <= y;
    expect(isApart).toBe(true);
  }
  // A trial does all the checks of a click, such as what lies on top, without the click.
  await message.click({ trial: true });
  await panel.getByRole('button', { name: texts.fr.names.close, exact: true }).click({ trial: true });
  await page.getByRole('link', { name: '© OpenStreetMap', exact: true }).click({ trial: true });
  await page.getByRole('button', { name: new RegExp(`^${texts.fr.names.filter.open}\\b`) }).click({ trial: true });
});

test('a list that opens beside a card shows its names, and the card of the next name lies over it', { tag: '@phone' }, async ({ page }) => {
  await openPage(page);
  await goTo(page, `nom=${names.id[0]}`);
  const card = page.getByRole('main').getByRole('region');
  await expect(card).toBeVisible();
  await openerOf(page).click();
  await panelOf(page).getByRole('button', { name: close, exact: true }).click({ trial: true });
  await lettersOf(page).last().click();
  await rowsOf(page).last().getByRole('button').click();
  await expect(card).toBeVisible();
  await expect(card).not.toHaveAccessibleName(names.name[0]!);
  await card.getByRole('button', { name: close, exact: true }).click();
  await expect(card).toHaveCount(0);
  await expect(panelOf(page)).toBeVisible();
});
