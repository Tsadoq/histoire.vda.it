import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { languages } from '../../src/languages';
import { counted } from '../../src/number';
import { tabTo } from './keyboard';
import { expectMap } from './map';
import {
  all,
  animals,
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

for (const language of languages) {
  test(`the list in ${language} says how many names it has, and gives each its commune and kind`, async ({ page }) => {
    const { count, noMatch } = texts[language].names.filter;
    const panel = panelOf(page, language);
    await showList(page, { language, from: madeUp });
    await expect(panel).toContainText(counted(language, count, madeUp.id.length));

    await goTo(page, 'theme=animal');
    await expect(panel).toContainText(counted(language, count, 8));
    await expect(rowsOf(page, language)).toHaveCount(8);
    const rows = await rowsOf(page, language).allInnerTexts();
    expect(rows.map(plain).sort()).toEqual(madeUpAnimals.map((place) => rowText(place, language, madeUp)).sort());

    await goTo(page, 'theme=plant');
    await expect(panel).toContainText(counted(language, count, 1));
    await goTo(page, 'theme=water');
    await expect(panel).toContainText(noMatch);
    await expect(rowsOf(page, language)).toHaveCount(0);
  });
}

test('a screen reader reaches every name in both directions, though few rows are built', async ({ page }) => {
  test.setTimeout(120_000);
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

test('the names stand in alphabetical order, whatever their accents and capitals', async ({ page }) => {
  await showList(page, { from: madeUp });
  await goTo(page, 'theme=animal');
  await expect(rowsOf(page)).toHaveCount(8);
  const texts = await rowsOf(page).allInnerTexts();
  expect(texts.map((text) => text.split('\n')[0])).toEqual(['Arpe', 'Arpe', 'arpette', 'Écluse', 'école', 'Ecot', 'yon', 'Zouc']);
});

test('the keyboard goes through the list from one Tab stop, and opens the name in focus', async ({ page }) => {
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

  await page.keyboard.press('End');
  await expect(rowAt(page, last)).toBeFocused();
  await expect(rowAt(page, last)).toBeInViewport({ ratio: 0.9 });
  await page.keyboard.press('ArrowDown');
  await expect(rowAt(page, last)).toBeFocused();
  await page.keyboard.press('Home');
  await expect(rowAt(page, 1)).toBeFocused();
  await expect(rowAt(page, 1)).toBeInViewport({ ratio: 0.9 });
});

test('Page Down and Page Up take the focus one page along', async ({ page }) => {
  await showList(page, { from: madeUp });
  await tabTo(page, rowsOf(page).getByRole('button'));
  const rows = (await seen(page)).length;
  const focused = async () => Number(await rowsOf(page).filter({ has: page.locator(':focus') }).getAttribute('aria-posinset'));

  const positions = [1];
  for (const [key, moves] of [['PageDown', 1], ['PageDown', 1], ['PageDown', 1], ['PageUp', -1], ['PageUp', -1]] as const) {
    await page.keyboard.press(key);
    await expect.poll(focused).not.toBe(positions.at(-1));
    const position = await focused();
    const step = (position - positions.at(-1)!) * moves;
    expect(step).toBeGreaterThanOrEqual(rows - 2);
    // No name is passed over unseen.
    expect(step).toBeLessThanOrEqual(rows);
    await expect(rowAt(page, position)).toBeInViewport({ ratio: 0.9 });
    positions.push(position);
  }
  for (let presses = 0; presses < 3; presses++) await page.keyboard.press('PageUp');
  await expect(rowAt(page, 1)).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.press('PageDown');
  await expect(rowAt(page, madeUp.id.length)).toBeFocused();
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
  await expect(async () => {
    const positions = await seen(page);
    expect(positions.length).toBeGreaterThan(2);
    expect(positions[0]).toBeGreaterThan(200);
    expect(positions).toEqual(positions.map((_, at) => positions[0]! + at));
    // Some browsers glide for a while after the wheel has turned.
    await page.waitForTimeout(100);
    expect(await seen(page)).toEqual(positions);
  }).toPass({ timeout: 10_000 });
}

test('scrolling far away neither empties the list nor loses the focus', async ({ page }) => {
  await showList(page);
  await tabTo(page, rowsOf(page).getByRole('button'));
  await scrollFar(page);

  await expect(rowAt(page, 1)).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(rowAt(page, 2)).toBeFocused();
  await expect(rowAt(page, 2)).toBeInViewport({ ratio: 0.9 });
});

test('each letter leads to the first name that starts with it', async ({ page }) => {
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

// Safari gives a button no focus by itself. The card gives the focus back to what had it.
test('a click on a name gives it the focus', async ({ page }) => {
  await showList(page);
  await rowAt(page, 3).click();
  await expect(rowAt(page, 3)).toBeFocused();
});

test('the list marks the name whose card is open', async ({ page }) => {
  await showList(page, { from: madeUp });
  await expect(rowsOf(page).locator('[aria-current]')).toHaveCount(0);
  // `Écluse`, the fourth in the order.
  await goTo(page, `nom=${madeUp.id[5]}`);
  await expect(rowsOf(page).locator('[aria-current=true]')).toHaveCount(1);
  await expect(rowAt(page, 4)).toHaveAttribute('aria-current', 'true');
});

test('another width of the window keeps the place in the list', async ({ page }) => {
  test.skip(page.viewportSize()!.width <= 860, 'sets sizes of its own');
  const heightOfFirst = async () => (await rowAt(page, (await seen(page))[0]!).boundingBox())!.height;
  await page.setViewportSize({ width: 320, height: 844 });
  // Each name takes one line more here than in the wide window.
  const name = madeUp.name.map((name) => `${name} dal nome lungo davvero`);
  await showList(page, { from: { ...madeUp, name } });
  await scrollFar(page);
  const [first] = await seen(page);
  const height = await heightOfFirst();

  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(async () => {
    const positions = await seen(page);
    expect(positions.length).toBeGreaterThan(2);
    expect(Math.abs(positions[0]! - first!)).toBeLessThanOrEqual(2);
    expect(height - (await heightOfFirst())).toBeGreaterThan(10);
  }).toPass({ timeout: 10_000 });
});

test('scrolling back up moves the names no farther than the wheel turns', async ({ page }) => {
  test.skip(page.viewportSize()!.width > 860, 'sets a size of phones');
  await page.setViewportSize({ width: 320, height: 844 });
  // Every third name takes two lines.
  const name = madeUp.name.map((name, place) => (place % 3 ? name : `${name} dal nome lungo davvero`));
  await showList(page, { from: { ...madeUp, name } });
  await scrollFar(page);
  for (let step = 0; step < 15; step++) {
    const row = rowAt(page, (await seen(page))[0]!);
    const { y } = (await row.boundingBox())!;
    await page.mouse.wheel(0, -100);
    await expect.poll(async () => Math.abs((await row.boundingBox())!.y - y - 100)).toBeLessThanOrEqual(2);
  }
});

/** Opens the list of a narrow phone, where most names take one line more than the list expects until it has built them. */
async function showLongNames(page: Page, names = madeUp.name) {
  await page.setViewportSize({ width: 320, height: 844 });
  const name = names.map((name) => `${name} dal nome lungo davvero`);
  await showList(page, { from: { ...madeUp, name } });
  const box = (await rowAt(page, 1).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
}

/** Waits until the list has stood still for longer than the pause that ends a scroll. */
async function rest(page: Page) {
  await expect(async () => {
    const before = await seen(page);
    await page.waitForTimeout(700);
    expect(await seen(page)).toEqual(before);
  }).toPass({ timeout: 10_000 });
}

test('the wheel reaches the last and the first name', async ({ page }) => {
  test.skip(page.viewportSize()!.width > 860, 'sets a size of phones');
  test.setTimeout(60_000);
  await showLongNames(page);
  for (const [direction, row, edge] of [[1, madeUp.id.length, -1], [-1, 1, 0]] as const) {
    await page.mouse.wheel(0, direction * 120_000);
    await rest(page);
    const isReached = () =>
      expect(rowAt(page, row)).toBeInViewport({ ratio: 0.9, timeout: 500 }).then(() => true, () => false);
    // On the way down the list can grow at its end, and the turn then stops a few names before it.
    for (let more = 0; direction > 0 && more < 3 && !(await isReached()); more++) {
      await page.mouse.wheel(0, direction * 120_000);
      await rest(page);
    }
    await expect(rowAt(page, row)).toBeInViewport({ ratio: 0.9 });
    expect((await seen(page)).at(edge)).toBe(row);
  }
});

test('the names do not leap when the wheel comes back to the top after pauses', async ({ page }) => {
  test.skip(page.viewportSize()!.width > 860, 'sets a size of phones');
  test.setTimeout(60_000);
  await showLongNames(page);
  // Far enough that the list builds names above the visible ones for the first time.
  await page.mouse.wheel(0, 5000);
  await rest(page);
  await page.mouse.wheel(0, -3500);
  await rest(page);
  let [first] = await seen(page);
  expect(first).toBeGreaterThan(10);
  for (let step = 0; step < 25 && first! > 1; step++) {
    const row = rowAt(page, first!);
    const { y } = (await row.boundingBox())!;
    await page.mouse.wheel(0, -250);
    await rest(page);
    expect((await row.boundingBox())!.y - y).toBeLessThanOrEqual(252);
    [first] = await seen(page);
  }
  expect(first).toBe(1);
});

test('a letter leads to its first name right after the wheel', async ({ page }) => {
  test.skip(page.viewportSize()!.width > 860, 'sets a size of phones');
  // The second letter begins so near the top that a list that is out of place cannot scroll to it.
  const names = madeUp.name.map((_, place) => `${place ? 'Bosco' : 'Alpe'} ${String(place).padStart(4, '0')} di Valbella`);
  await showLongNames(page, names);
  const letter = lettersOf(page).nth(1);
  await letter.focus();
  await page.mouse.wheel(0, 5000);
  await expect.poll(async () => (await seen(page))[0], { intervals: [20] }).toBeGreaterThan(50);
  await letter.press('Enter');
  await expect(rowAt(page, 2)).toBeFocused();
  await rest(page);
  expect((await seen(page))[0]).toBe(2);
  // Only names of two lines move the list out of its place.
  expect((await rowAt(page, 2).boundingBox())!.height).toBeGreaterThan(60);
});

test('the open list follows the names that match', async ({ page }) => {
  await showList(page);
  await tabTo(page, rowsOf(page).getByRole('button'));
  await page.keyboard.press('End');
  await expect(rowAt(page, all.length)).toBeFocused();

  await goTo(page, 'theme=animal');
  await expect(panelOf(page)).toContainText(counted('it', texts.it.names.filter.count, animals.length));
  await expect.poll(async () => (await seen(page)).length).toBeGreaterThan(2);
  await expect(rowsOf(page).first()).toHaveAttribute('aria-posinset', '1');
  const { heard } = await readThrough(page, 'end');
  expect(heard.map(({ text }) => plain(text)).sort()).toEqual(animals.map((place) => rowText(place)).sort());
  expect(new Set(heard.map(({ size }) => size))).toEqual(new Set([animals.length]));

  await goTo(page, '');
  await expect(rowsOf(page).first()).toHaveAttribute('aria-setsize', String(all.length));
});

for (const [way, shut] of [
  ['Escape', (page: Page) => page.keyboard.press('Escape')],
  ['the button that opened it', (page: Page) => openerOf(page).press('Enter')],
  ['its cross', (page: Page) => panelOf(page).getByRole('button', { name: close, exact: true }).click()],
] as const) {
  test(`${way} closes the list and returns the focus`, async ({ page }) => {
    await openPage(page);
    await expect(panelOf(page)).toBeHidden();
    await expect(openerOf(page)).toHaveAttribute('aria-expanded', 'false');
    await openerOf(page).press('Enter');
    await expect(panelOf(page)).toBeVisible();
    await expect(openerOf(page)).toHaveAttribute('aria-expanded', 'true');
    await tabTo(page, rowsOf(page).getByRole('button'));

    await shut(page);
    await expect(panelOf(page)).toBeHidden();
    await expect(openerOf(page)).toBeFocused();
    await expect(openerOf(page)).toHaveAttribute('aria-expanded', 'false');
  });
}

test('Escape closes a list that opened by itself, while nothing has the focus', async ({ page }) => {
  await withoutWebGL2(page);
  await openPage(page);
  await expect(rowAt(page, 1)).toBeVisible();
  await expect(page.locator('body')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(panelOf(page)).toBeHidden();
  await expect(openerOf(page)).toBeFocused();
});

test('the list stays open when something else has used Escape', async ({ page }) => {
  await showList(page);
  await panelOf(page).evaluate((element) => {
    element.addEventListener('keydown', (event) => event.preventDefault(), { once: true });
  });
  await lettersOf(page).first().focus();
  await page.keyboard.press('Escape');
  await expect(openerOf(page)).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(panelOf(page)).toBeHidden();
});

test('long names are whole on the narrowest phone and cover no other row', async ({ page }) => {
  test.skip(page.viewportSize()!.width > 860, 'sets a size of phones');
  await page.setViewportSize({ width: 320, height: 568 });
  // The longest name of all, among short ones and in six communes.
  const longest = names.name.reduce((longest, name) => (name.length > longest.length ? name : longest));
  await showList(page, { from: { ...madeUp, name: madeUp.name.map((name, place) => (place === 5 ? longest : name)) } });
  await goTo(page, 'theme=animal');
  await expect(rowsOf(page)).toHaveCount(8);
  const row = rowsOf(page).filter({ hasText: longest }).getByRole('button');
  await row.scrollIntoViewIfNeeded();

  const faults = await rowsOf(page).evaluateAll((rows) => {
    const boxes = rows.map((row) => row.getBoundingClientRect());
    return rows.flatMap((row, at) => {
      const parts = [row, ...row.querySelectorAll<HTMLElement>('*')];
      const cut = parts.some(
        (part) => part.clientWidth > 1 && (part.scrollWidth > part.clientWidth + 1 || part.scrollHeight > part.clientHeight + 1),
      );
      const covers = at > 0 && boxes[at]!.top < boxes[at - 1]!.bottom - 1;
      return cut || covers || boxes[at]!.right > innerWidth ? [(row as HTMLElement).innerText] : [];
    });
  });
  expect(faults).toEqual([]);
});

test('without WebGL2 the open list and the message leave each other free', async ({ page }) => {
  test.skip(page.viewportSize()!.width <= 860, 'sets sizes of its own');
  await withoutWebGL2(page);
  // The longest of the three messages.
  await page.goto('/fr/noms-et-origines/');
  const panel = panelOf(page, 'fr');
  const message = page.getByText(texts.fr.names.map.notAvailable, { exact: true });
  await expect(rowsOf(page, 'fr').first()).toBeVisible();

  for (const [width, height] of [
    [1440, 900], [1024, 768], [1280, 680], [932, 430], [844, 390], [844, 330], [667, 320], [568, 320], [390, 844], [390, 664], [320, 568],
  ] as const) {
    await page.setViewportSize({ width, height });
    const size = `${width}x${height}`;
    await expect(message, size).toBeInViewport({ ratio: 1 });
    const [text, main, ...others] = await Promise.all(
      [message, page.getByRole('main'), panel, page.locator('.filter-line')].map(async (part) => (await part.boundingBox())!),
    );
    expect(text!.y + text!.height, size).toBeLessThanOrEqual(main!.y + main!.height);
    for (const { x, y, width, height } of others) {
      const isApart = text!.x >= x + width || text!.x + text!.width <= x || text!.y >= y + height || text!.y + text!.height <= y;
      expect(isApart, size).toBe(true);
    }
    // A trial does all the checks of a click, such as what lies on top, without the click.
    await message.click({ trial: true });
    await panel.getByRole('button', { name: texts.fr.names.close, exact: true }).click({ trial: true });
    await page.getByRole('link', { name: '© OpenStreetMap', exact: true }).click({ trial: true });
    await page.getByRole('button', { name: new RegExp(`^${texts.fr.names.filter.open}\\b`) }).click({ trial: true });
  }
});

for (const withMap of [true, false]) {
  test(`the open list and the sentence leave each other free, ${withMap ? 'beside the map' : 'with the message'}`, async ({ page }) => {
    test.skip(page.viewportSize()!.width <= 860, 'sets sizes of its own');
    await page.addInitScript(() => localStorage.setItem('filter-form', 'sentence'));
    if (!withMap) await withoutWebGL2(page);
    await page.goto('/fr/noms-et-origines/#theme=animal&theme=plant&theme=event_or_legend&kind=mountain&language=latin');
    if (withMap) {
      await expectMap(page);
      await openerOf(page, 'fr').click();
    }
    await expect(rowsOf(page, 'fr').first()).toBeVisible();
    const words = page.getByRole('main').locator('button[aria-haspopup=listbox]');
    const { map } = texts.fr.names;
    const beside = withMap ? page.getByRole('button', { name: map.closer, exact: true }) : page.getByText(map.notAvailable, { exact: true });

    for (const [width, height] of [
      [1440, 900], [1366, 650], [1000, 640], [844, 390], [820, 1180], [568, 320], [390, 844], [390, 664], [360, 640], [320, 568],
    ] as const) {
      await page.setViewportSize({ width, height });
      const size = `${width}x${height}`;
      const parts = [panelOf(page, 'fr'), words.first().locator('xpath=ancestor::*[contains(@class, "glass")]'), beside];
      const boxes = await Promise.all(parts.map(async (part) => (await part.boundingBox())!));
      boxes.forEach((one, at) => {
        for (const other of boxes.slice(at + 1)) {
          const isApart =
            one.x >= other.x + other.width || one.x + one.width <= other.x || one.y >= other.y + other.height || one.y + one.height <= other.y;
          expect(isApart, size).toBe(true);
        }
      });
      // A trial does all the checks of a click, such as what lies on top, without the click.
      await beside.click({ trial: true });
      await words.first().click({ trial: true });
      await words.last().click({ trial: true });
      await panelOf(page, 'fr').getByRole('button', { name: texts.fr.names.close, exact: true }).click({ trial: true });
      for (const form of await page.getByRole('radio').all()) await form.click({ trial: true });
      await openerOf(page, 'fr').click({ trial: true });
    }
  });
}

for (const form of ['buttons', 'sentence']) {
  test(`a card from the list leaves everything beside it in reach, with the filter as ${form}`, async ({ page }) => {
    test.skip(page.viewportSize()!.width <= 860, 'sets sizes of its own');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript((form) => localStorage.setItem('filter-form', form), form);
    await withoutWebGL2(page);
    await page.goto('/fr/noms-et-origines/#theme=animal&theme=plant&theme=event_or_legend&kind=mountain&language=latin');
    await rowsOf(page, 'fr').first().getByRole('button').click();
    const card = page.getByRole('main').getByRole('region');
    await expect(card.locator('.card-text').first()).toBeVisible();
    const message = page.getByText(texts.fr.names.map.notAvailable, { exact: true });
    const filter = page.getByRole('main').locator(form === 'sentence' ? '.sentence' : '.filter-line');
    const cross = { name: texts.fr.names.close, exact: true };

    for (const [width, height] of [
      [1440, 900], [1366, 650], [1000, 640], [844, 390], [820, 1180], [568, 320], [390, 844], [390, 664], [360, 640], [320, 568],
    ] as const) {
      await page.setViewportSize({ width, height });
      const size = `${width}x${height}`;
      // On an upright phone the card lies over the list, which shows again when it closes.
      const isBeside = width > height;
      const parts = [card, message, filter, ...(isBeside ? [panelOf(page, 'fr')] : [])];
      const seen = await Promise.all(parts.map((part) => part.evaluate((part) => part.checkVisibility({ visibilityProperty: true, opacityProperty: true }))));
      const boxes = await Promise.all(parts.filter((_, at) => seen[at]).map(async (part) => (await part.boundingBox())!));
      boxes.forEach((one, at) => {
        for (const other of boxes.slice(at + 1)) {
          const isApart =
            one.x >= other.x + other.width || one.x + one.width <= other.x || one.y >= other.y + other.height || one.y + one.height <= other.y;
          expect(isApart, size).toBe(true);
        }
      });
      // A trial does all the checks of a click, such as what lies on top, without the click.
      await message.click({ trial: true });
      await card.getByRole('button', cross).click({ trial: true });
      if (isBeside) await panelOf(page, 'fr').getByRole('button', cross).click({ trial: true });
      for (const radio of await page.getByRole('radio').all()) await radio.click({ trial: true });
      await openerOf(page, 'fr').click({ trial: true });
    }
  });
}

test('a list that opens beside a card shows its names, and the card of the next name lies over it', async ({ page }) => {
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

test('letters twice as large leave room for the names and the cross', async ({ page }) => {
  await page.addInitScript(() => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync('html { font-size: 200% }');
    document.adoptedStyleSheets.push(sheet);
  });
  await withoutWebGL2(page);
  const { width } = page.viewportSize()!;
  if (width <= 860) await page.setViewportSize({ width, height: 664 });
  await page.route('**/data/names.json', (route) => route.fulfill({ json: madeUp }));
  await page.goto('/it/noms-et-origines/');
  await expect(rowAt(page, 1)).toBeVisible();
  await expect.poll(async () => (await seen(page)).length).toBeGreaterThanOrEqual(2);
  await rowAt(page, 1).click({ trial: true });
  await panelOf(page).getByRole('button', { name: close, exact: true }).click({ trial: true });
});

test('the list has no fault that axe finds', async ({ page }) => {
  await showList(page);
  await expect(rowAt(page, 1)).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).include('.list-open').include('.list-panel').analyze();
  expect(violations.flatMap(({ id, nodes }) => nodes.map(({ html }) => `${id}: ${html}`))).toEqual([]);
});
