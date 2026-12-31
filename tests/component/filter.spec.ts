import { expect, test, type Locator, type Page } from '@playwright/test';
import type { Language } from '../../src/languages';
import { groups, type Choice } from '../../src/names/filter';
import { counted, written } from '../../src/number';
import fr from '../../src/texts/fr.json' with { type: 'json' };
import it from '../../src/texts/it.json' with { type: 'json' };
import { shownBy } from '../filter-choices';
import { namesOf, opener, withoutMap } from './filter-forms';

const { filter } = it.names;

const keys = { themes: 'theme', kinds: 'kind', languages: 'language' };

/** Opens the names page with a choice in its address, over the still picture of the map. */
async function open(page: Page, chosen: Partial<Choice> = {}, language: Language = 'it') {
  await withoutMap(page);
  const values = groups.flatMap((group) => (chosen[group] ?? []).map((value) => [keys[group], value]));
  await page.goto(`/${language}/noms-et-origines/#${new URLSearchParams(values)}`);
  await expect(line(page)).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

async function openPanel(page: Page, chosen?: Partial<Choice>) {
  await open(page, chosen);
  await opener(page).click();
}

const main = (page: Page) => page.getByRole('main');
const panel = (page: Page) => page.getByRole('dialog', { name: filter.title, exact: true });
const line = (page: Page) => main(page).locator('.filter-bar').getByRole('status');

/** The button of a value, whose name may go on with a number. */
const valueIn = (part: Page | Locator, name: string, count?: number) => {
  const number = count === undefined ? '(\\W|$)' : `\\W+${written('it', count).replace('.', '\\.')}([^\\d.]|$)`;
  return part.getByRole('button', { name: new RegExp(`^${name}${number}`) });
};

/** The buttons of values beside the panel, which is closed. */
const row = (page: Page) => main(page).locator('button[aria-pressed]');

test('the panel offers every value with the number of names that it shows', async ({ page }) => {
  await openPanel(page);
  const names = await namesOf(page);

  const headings = [
    { key: 'themes', values: it.themes, size: 21 },
    { key: 'kinds', values: it.kinds, size: 9 },
    { key: 'languages', values: { ...it.languageGroups, not_known: it.languageNotKnown }, size: 13 },
  ] as const;
  const expectCounts = async (choice: Partial<Choice>) => {
    for (const { key, values, size } of headings) {
      const group = panel(page).getByRole('group', { name: filter.headings[key], exact: true });
      await expect(group.getByRole('button')).toHaveCount(size);
      for (const [value, { name }] of Object.entries(values)) {
        const count = shownBy(names, { ...choice, [key]: [value] });
        await expect(valueIn(group, name, count), `${key}: ${value}`).toHaveCount(1);
      }
    }
  };
  await expectCounts({});

  // Many screen readers pass over a line that enters the page together with its text.
  const before = await line(page).elementHandle({ timeout: 5000 });
  await valueIn(panel(page), it.themes.animal.name).click();
  await expectCounts({ themes: ['animal'] });
  const says = counted('it', filter.count, shownBy(names, { themes: ['animal'] }));
  await expect.poll(() => before!.textContent()).toBe(says);
  expect(await before!.evaluate((line) => line.isConnected)).toBe(true);
  await expect(valueIn(panel(page), it.themes.animal.name)).toHaveAttribute('aria-pressed', 'true');
});

test('the row has some themes and every chosen value, which it can remove', { tag: '@phone' }, async ({ page }) => {
  const themes = Object.values(it.themes).map(({ name }) => name);
  await open(page);
  await expect(opener(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(panel(page)).toBeHidden();
  const offered = await row(page).allInnerTexts();
  expect(offered.length).toBeGreaterThanOrEqual(3);
  expect(offered.length).toBeLessThan(themes.length);
  for (const text of offered) expect(themes.some((name) => text.startsWith(name)), text).toBe(true);
  await expect(main(page).locator('button[aria-pressed=true]')).toHaveCount(0);

  const first = row(page).first();
  for (const pressed of ['true', 'false']) {
    await first.press('Space');
    await expect(first).toHaveAttribute('aria-pressed', pressed);
    await expect(first).toBeFocused();
  }

  // A theme that only the choice brings into the row.
  await open(page, { themes: ['landform'], kinds: ['mountain'], languages: ['not_known'] });
  const chosen = [it.themes.landform.name, it.kinds.mountain.name, it.languageNotKnown.name];
  await expect(main(page).locator('button[aria-pressed=true]')).toHaveCount(3);
  await expect(opener(page)).toHaveAccessibleName(new RegExp(`^${filter.open}\\W+3\\b`));
  for (const name of chosen) await expect(valueIn(main(page), name)).toHaveAttribute('aria-pressed', 'true');

  await valueIn(main(page), it.kinds.mountain.name).press('Space');
  await expect(valueIn(main(page), it.kinds.mountain.name)).toHaveCount(0);
  await expect(main(page).locator('button[aria-pressed=true]')).toHaveCount(2);
  // The button is gone, and a lost focus would send the keyboard back to the top of the page.
  await expect(page.locator('body')).not.toBeFocused();
});

test('a button beside the number and one in the panel show all names again, and Escape and three buttons close the panel', async ({ page, context }) => {
  test.slow();
  // In a page of its own, and softly, so that a fault here does not hide those below.
  await test.step('one button beside the number and one in the panel show all names again', async () => {
    const tab = await context.newPage();
    const chosen = { themes: ['animal', 'plant'], kinds: ['mountain'], languages: ['latin'] };
    const all = counted('it', filter.count, (await namesOf(tab)).kind.length);
    for (const inPanel of [false, true]) {
      await (inPanel ? openPanel : open)(tab, chosen);
      await expect.soft(line(tab)).not.toHaveText(all);
      const part = inPanel ? panel(tab) : main(tab);
      await part.getByRole('button', { name: filter.showAll, exact: true }).press('Enter');

      await expect.soft(main(tab).locator('button[aria-pressed=true]')).toHaveCount(0);
      await expect.soft(line(tab)).toHaveText(all);
      await expect.soft(tab.locator('body')).not.toBeFocused();
    }
    await tab.close();
  });

  await test.step('Escape, unless something else has used it, and three buttons close the panel and return the focus', async () => {
    await open(page);
    const shows = counted('it', filter.show, (await namesOf(page)).kind.length);
    for (const [way, close] of [
      ['Escape', () => page.keyboard.press('Escape')],
      ['the button that opened it', () => opener(page).click()],
      ['its cross', () => panel(page).getByRole('button', { name: it.names.close, exact: true }).click()],
      ['the button with the number of names', () => panel(page).getByRole('button', { name: shows, exact: true }).click()],
    ] as const) {
      await opener(page).press('Enter');
      await expect(panel(page)).toBeVisible();
      await expect(opener(page)).toHaveAttribute('aria-expanded', 'true');
      // The next Tab then leads to the values, not through the rest of the row.
      await expect.poll(() => panel(page).evaluate((element) => element.contains(document.activeElement))).toBe(true);

      await close();
      await expect(panel(page), way).toBeHidden();
      await expect(opener(page), way).toBeFocused();
      await expect(opener(page), way).toHaveAttribute('aria-expanded', 'false');
    }

    await opener(page).press('Enter');
    await panel(page).evaluate((element) => {
      element.addEventListener('keydown', (event) => event.preventDefault(), { once: true });
    });
    await page.keyboard.press('Escape');
    await expect(panel(page), 'something else has used Escape').toBeVisible();
  });
});

test('the open panel leaves room for the map', { tag: '@phone' }, async ({ page }) => {
  await openPanel(page);
  const map = (await main(page).boundingBox())!;
  const box = (await panel(page).boundingBox())!;
  // From below, perhaps with a strip under it for the credit.
  expect(Math.abs(map.y + map.height - box.y - box.height)).toBeLessThanOrEqual(24);
  expect((box.y - map.y) / map.height).toBeGreaterThan(0.25);
  // A trial does all the checks of a click, such as what lies on top, without the click.
  await page.getByRole('link', { name: it.frame.allPages, exact: true }).click({ trial: true });
  await panel(page).getByRole('button', { name: it.names.close, exact: true }).click({ trial: true });
  // The last value lies far down in the panel.
  await valueIn(panel(page), it.languageNotKnown.name).click({ trial: true });
});

/** Letters twice as large, as a visitor can set them in the browser. */
const enlargeLetters = (page: Page) =>
  page.addInitScript(() => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync('html { font-size: 200% }');
    document.adoptedStyleSheets.push(sheet);
  });

/** The numbers on the map's area that are broken over several lines. */
const brokenNumbers = (page: Page) =>
  main(page).evaluate((element) => {
    const broken: string[] = [];
    const nodes = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    while (nodes.nextNode()) {
      const text = nodes.currentNode;
      // With its separator, which in French is a space.
      for (const { 0: number, index } of text.nodeValue!.matchAll(/\d(?:[\d.,\s]*\d)?/g)) {
        const range = document.createRange();
        range.setStart(text, index);
        range.setEnd(text, index + number.length);
        const lines = new Set([...range.getClientRects()].map(({ top }) => Math.round(top)));
        if (lines.size > 1) broken.push(`${number} in ${text.parentElement!.parentElement!.textContent}`);
      }
    }
    return broken;
  });

test('letters twice as large fit in the panel', { tag: '@phone' }, async ({ page }) => {
  await enlargeLetters(page);
  await open(page, { themes: ['animal'], kinds: ['mountain'] }, 'fr');
  const texts = fr.names.filter;
  await main(page).getByRole('button', { name: new RegExp(`^${texts.open}\\b`) }).click();
  const dialog = page.getByRole('dialog', { name: texts.title, exact: true });
  const plants = valueIn(dialog, fr.themes.plant.name);
  await plants.click();
  await expect(plants).toHaveAttribute('aria-pressed', 'true');

  const outside = await dialog.evaluate((element) => {
    const { left, right } = element.getBoundingClientRect();
    return [...element.querySelectorAll('button')]
      .filter((button) => {
        const box = button.getBoundingClientRect();
        return box.left < left || box.right > right || button.scrollWidth > button.clientWidth;
      })
      .map(({ textContent }) => textContent);
  });
  expect.soft(outside, 'texts past an edge').toEqual([]);
  expect.soft(await brokenNumbers(page), 'numbers on several lines').toEqual([]);

  const hidden = await dialog.locator('button[aria-pressed]').evaluateAll((buttons) =>
    buttons.flatMap((button) => {
      button.scrollIntoView({ block: 'center' });
      const { left, top, width, height } = button.getBoundingClientRect();
      let seen = 0;
      for (let y = top + 0.5; y < top + height; y++) {
        if (button.contains(document.elementFromPoint(left + width / 2, y))) seen++;
      }
      // The size of a comfortable target for a finger.
      return seen < Math.min(44, Math.floor(height)) ? [`${button.textContent}: ${seen} of ${Math.round(height)} px`] : [];
    }),
  );
  expect.soft(hidden, 'values that do not come into sight').toEqual([]);
});
