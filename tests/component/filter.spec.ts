import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import type { Language } from '../../src/languages';
import { groups, type Choice } from '../../src/names/filter';
import { counted, written } from '../../src/number';
import en from '../../src/texts/en.json' with { type: 'json' };
import fr from '../../src/texts/fr.json' with { type: 'json' };
import it from '../../src/texts/it.json' with { type: 'json' };
import { choiceShowing, shownBy } from '../filter-choices';
import { namesOf, opener, withoutMap } from './filter-forms';
import { tabTo } from './keyboard';
import { patience } from './map';
import { goTo, names } from './name-list';

const texts = { it, fr, en };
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

  await valueIn(panel(page), it.themes.animal.name).click();
  await expectCounts({ themes: ['animal'] });
  await expect(valueIn(panel(page), it.themes.animal.name)).toHaveAttribute('aria-pressed', 'true');
});

test('the row has some themes and every chosen value, which it can remove', async ({ page }) => {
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

test('a value without names cannot be chosen, but it can be removed', async ({ page }) => {
  const empty = choiceShowing(await namesOf(page), 0);
  await openPanel(page, empty);
  const button = valueIn(panel(page), it.kinds[empty.kinds[0] as keyof typeof it.kinds].name);
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await expect(button).toBeEnabled();

  await button.press('Enter');
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await expect(button).toBeDisabled();
  await expect(button).toBeFocused();

  await button.press('Enter');
  // What the page would do, it has done by the time of the next choice.
  const theme = valueIn(panel(page), it.themes[empty.themes[0] as keyof typeof it.themes].name);
  await theme.press('Enter');
  await expect(theme).toHaveAttribute('aria-pressed', 'false');
  await expect(button).toHaveAttribute('aria-pressed', 'false');
});

test('a further value comes after those chosen before', async ({ page }) => {
  await openPanel(page, { themes: ['plant'] });
  await valueIn(panel(page), it.themes.animal.name).click();
  await expect.poll(() => new URL(page.url()).hash).toBe('#theme=plant&theme=animal');
});

for (const [language, matching] of [
  ['it', 'many'],
  ['en', 'all'],
  ['fr', 'one'],
  ['it', 'no'],
] as const) {
  test(`a line says how many names match, ${matching} of them, in ${language}`, async ({ page }) => {
    const names = await namesOf(page);
    const chosen = {
      many: { themes: ['animal'] },
      all: {},
      one: choiceShowing(names, 1),
      no: choiceShowing(names, 0),
    }[matching];
    const { open: openText, count, noMatch, show } = texts[language].names.filter;
    const number = shownBy(names, chosen);
    const says = number ? counted(language, count, number) : noMatch;

    await open(page, chosen, language);
    await expect(line(page)).toHaveText(says);

    if (!number) return;
    await main(page).getByRole('button', { name: new RegExp(`^${openText}\\b`) }).click();
    const shows = counted(language, show, number);
    await expect(page.getByRole('dialog').getByRole('button', { name: shows, exact: true })).toBeVisible();
  });
}

test('a screen reader hears the number after a choice', async ({ page }) => {
  await openPanel(page);
  // Many screen readers pass over a line that enters the page together with its text.
  const before = await line(page).elementHandle({ timeout: 5000 });
  await valueIn(panel(page), it.themes.animal.name).click();

  const number = shownBy(await namesOf(page), { themes: ['animal'] });
  await expect.poll(() => before!.textContent()).toContain(counted('it', filter.count, number));
});

for (const place of ['beside the number', 'in the panel'] as const) {
  test(`one button ${place} shows all names again`, async ({ page }) => {
    const chosen = { themes: ['animal', 'plant'], kinds: ['mountain'], languages: ['latin'] };
    await (place === 'in the panel' ? openPanel : open)(page, chosen);
    const all = (await namesOf(page)).kind.length;
    await expect(line(page)).not.toHaveText(counted('it', filter.count, all));
    const part = place === 'in the panel' ? panel(page) : main(page);
    await part.getByRole('button', { name: filter.showAll, exact: true }).press('Enter');

    await expect(main(page).locator('button[aria-pressed=true]')).toHaveCount(0);
    await expect(line(page)).toHaveText(counted('it', filter.count, all));
    await expect(page.locator('body')).not.toBeFocused();
  });
}

for (const [way, close] of [
  ['Escape', (page: Page) => page.keyboard.press('Escape')],
  ['the button that opened it', (page: Page) => opener(page).click()],
  ['its cross', (page: Page) => panel(page).getByRole('button', { name: it.names.close, exact: true }).click()],
  [
    'the button with the number of names',
    async (page: Page) => {
      const shows = counted('it', filter.show, (await namesOf(page)).kind.length);
      await panel(page).getByRole('button', { name: shows, exact: true }).click();
    },
  ],
] as const) {
  test(`${way} closes the panel and returns the focus`, async ({ page }) => {
    await open(page);
    await opener(page).press('Enter');
    await expect(panel(page)).toBeVisible();
    await expect(opener(page)).toHaveAttribute('aria-expanded', 'true');
    // The next Tab then leads to the values, not through the rest of the row.
    await expect.poll(() => panel(page).evaluate((element) => element.contains(document.activeElement))).toBe(true);

    await close(page);
    await expect(panel(page)).toBeHidden();
    await expect(opener(page)).toBeFocused();
    await expect(opener(page)).toHaveAttribute('aria-expanded', 'false');
  });
}

for (const size of [undefined, { width: 360, height: 640 }, { width: 844, height: 390 }]) {
  test(`the open panel leaves room for the map${size ? ` at ${size.width}x${size.height}` : ''}`, async ({ page }) => {
    const small = page.viewportSize()!.width <= 860;
    test.skip(!!size && !small, 'a size for the other screens');
    if (size) await page.setViewportSize(size);
    await openPanel(page);

    const map = (await main(page).boundingBox())!;
    const box = (await panel(page).boundingBox())!;
    if (size && size.height < size.width) {
      expect(box.width / map.width).toBeLessThan(0.6);
    } else if (small) {
      // From below, perhaps with a strip under it for the credit.
      expect(Math.abs(map.y + map.height - box.y - box.height)).toBeLessThanOrEqual(24);
      expect((box.y - map.y) / map.height).toBeGreaterThan(0.25);
    } else {
      expect(box.width / map.width).toBeLessThan(0.5);
      // A trial does all the checks of a click, such as what lies on top, without the click.
      await page.getByRole('link', { name: '© OpenStreetMap', exact: true }).click({ trial: true });
    }
    await page.getByRole('link', { name: it.frame.allPages, exact: true }).click({ trial: true });
    await panel(page).getByRole('button', { name: it.names.close, exact: true }).click({ trial: true });

    // The last value lies far down in the panel.
    await valueIn(panel(page), it.languageNotKnown.name).click();
    await expect(valueIn(panel(page), it.languageNotKnown.name)).toHaveAttribute('aria-pressed', 'true');
  });
}

test('on a phone on its side no scraps of the row stand between the open panel and a card', async ({ page }) => {
  test.skip(page.viewportSize()!.width > 860, 'sets the size of a phone');
  await open(page);
  await goTo(page, `nom=${names.id[0]}`);
  await expect(main(page).locator('.card')).toBeVisible();
  const bar = main(page).locator('.filter-bar');
  await page.setViewportSize({ width: 844, height: 390 });
  await opener(page).click();
  await expect(panel(page)).toBeFocused();
  await expect(bar).toHaveCSS('opacity', '0');
  // Whoever cannot see it does not press it by chance.
  await expect(opener(page)).toHaveCSS('pointer-events', 'none');
  // With the keyboard in it, the focus has to be seen.
  await tabTo(page, opener(page), true);
  await expect(panel(page)).toBeVisible();
  await expect(bar).toHaveCSS('opacity', '1');
  await page.keyboard.press('Escape');
  await expect(opener(page)).toBeFocused();
  await expect(bar).toHaveCSS('opacity', '1');
});

test('the panel stays open when something else has used Escape', async ({ page }) => {
  await openPanel(page);
  await panel(page).evaluate((element) => {
    element.addEventListener('keydown', (event) => event.preventDefault(), { once: true });
  });
  await page.keyboard.press('Escape');
  await expect(opener(page)).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(panel(page)).toBeHidden();
});

test('in a low window the number shows while one chooses, and the title covers no value', async ({ page }) => {
  const { width } = page.viewportSize()!;
  await page.setViewportSize({ width, height: 600 });
  await openPanel(page);
  await valueIn(panel(page), it.themes.animal.name).click();
  const number = shownBy(await namesOf(page), { themes: ['animal'] });
  // Where the line is not hidden, nothing lies over it.
  const place =
    width > 860 ? panel(page).getByRole('button', { name: counted('it', filter.show, number), exact: true }) : line(page);
  await expect(place).toBeInViewport({ ratio: 1 });
  // A trial does all the checks of a click, such as what lies on top, without the click.
  await place.click({ trial: true });

  const values = panel(page).locator('button[aria-pressed]');
  const covered = await values.evaluateAll(async (buttons, title) => {
    const found: (string | null)[] = [];
    // From the last to the first, as Shift and Tab go.
    for (const button of buttons.reverse() as HTMLElement[]) {
      button.focus();
      // Safari scrolls to it only with the next frame.
      for (let frames = 0; frames < 2; frames++) await new Promise(requestAnimationFrame);
      if (button.getBoundingClientRect().top < title!.getBoundingClientRect().bottom) found.push(button.textContent);
    }
    return found;
  }, await panel(page).getByRole('button', { name: it.names.close, exact: true }).elementHandle());
  expect(covered).toEqual([]);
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

/** Whether the whole text of one of the elements is seen where it stands, with nothing over it. */
const isSeen = (target: Locator) =>
  target.evaluateAll((elements) =>
    elements.some((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      const rows = [...range.getClientRects()];
      return (
        element.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
        rows.length > 0 &&
        rows.every(({ left, right, top, bottom }) =>
          [left + 1, right - 1].every((x) =>
            [top + 1, bottom - 1].every((y) => element.contains(document.elementFromPoint(x, y))),
          ),
        )
      );
    }),
  );

for (const size of [
  undefined,
  { width: 375, height: 667 },
  { width: 320, height: 568 },
  { width: 861, height: 510 },
  { width: 1280, height: 620 },
]) {
  test(`letters twice as large fit in the panel${size ? ` at ${size.width}x${size.height}` : ''}`, async ({ page }) => {
    const wide = page.viewportSize()!.width > 860;
    test.skip(!!size && size.width > 860 !== wide, 'a size for the other screens');
    if (size) await page.setViewportSize(size);
    await enlargeLetters(page);
    await open(page, { themes: ['animal'], kinds: ['mountain'] }, 'fr');
    const own = fr.names.filter;
    await main(page).getByRole('button', { name: new RegExp(`^${own.open}\\b`) }).click();
    const dialog = page.getByRole('dialog', { name: own.title, exact: true });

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

    const plants = valueIn(dialog, fr.themes.plant.name);
    await plants.click();
    await expect(plants).toHaveAttribute('aria-pressed', 'true');
    if (wide) {
      const number = shownBy(await namesOf(page), { themes: ['animal', 'plant'], kinds: ['mountain'] });
      const onLine = line(page).filter({ hasText: counted('fr', own.count, number) });
      const onButton = dialog.getByRole('button', { name: counted('fr', own.show, number), exact: true });
      await expect.poll(async () => (await isSeen(onLine)) || (await isSeen(onButton)), 'the number is seen').toBe(true);
    }
  });
}

for (const size of [undefined, { width: 320, height: 568 }]) {
  test(`letters twice as large fit beside the buttons of the map${size ? ` at ${size.width}x${size.height}` : ''}`, async ({
    page,
  }) => {
    test.setTimeout(3 * patience);
    test.skip(!!size && page.viewportSize()!.width > 860, 'a size for the other screens');
    if (size) await page.setViewportSize(size);
    await enlargeLetters(page);
    await page.goto('/fr/noms-et-origines/#theme=animal&kind=mountain');
    await expect(line(page)).toBeVisible();
    const { closer, farther, wholeValley } = fr.names.map;
    const ofMap = [closer, farther, wholeValley].map((name) => page.getByRole('button', { name, exact: true }));
    await expect(ofMap[0]!).toBeVisible({ timeout: patience });

    const showAll = main(page).getByRole('button', { name: fr.names.filter.showAll, exact: true });
    const { button, plate, text } = await showAll.evaluate((element) => {
      const box = (part: Element | Range) => {
        const { left, top, right, bottom } = part.getBoundingClientRect();
        return { left, top, right, bottom };
      };
      const range = document.createRange();
      range.selectNodeContents(element);
      return { button: box(element), plate: box(element.closest('.glass')!), text: box(range) };
    });
    for (const [part, box] of Object.entries({ button, text })) {
      expect.soft(box.left, `${part}, left`).toBeGreaterThanOrEqual(plate.left - 0.5);
      expect.soft(box.right, `${part}, right`).toBeLessThanOrEqual(plate.right + 0.5);
      expect.soft(box.top, `${part}, top`).toBeGreaterThanOrEqual(plate.top - 0.5);
      expect.soft(box.bottom, `${part}, bottom`).toBeLessThanOrEqual(plate.bottom + 0.5);
    }
    expect.soft(await brokenNumbers(page), 'numbers on several lines').toEqual([]);

    for (const target of ofMap) {
      const { x, y, width, height } = (await target.boundingBox())!;
      for (const box of [plate, button]) {
        const apart = box.right <= x || x + width <= box.left || box.bottom <= y || y + height <= box.top;
        expect.soft(apart, `${await target.getAttribute('aria-label')} is free`).toBe(true);
      }
      // A trial does all the checks of a click, such as what lies on top, without the click.
      await target.click({ trial: true, timeout: 5000 });
    }
    await showAll.click();
    await expect(showAll).toHaveCount(0);
  });
}

test('the filter has no fault that axe finds', async ({ page }) => {
  await openPanel(page, { themes: ['animal'], kinds: ['mountain'] });
  // Axe does not judge the colours of what is scrolled out of sight.
  await valueIn(panel(page), it.themes.animal.name).scrollIntoViewIfNeeded();
  const { violations } = await new AxeBuilder({ page }).include('.filter-bar').include('.filter-panel').analyze();
  expect(violations).toEqual([]);
});
