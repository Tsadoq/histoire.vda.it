import { AxeBuilder } from '@axe-core/playwright';
import { test, type Locator, type Page } from '@playwright/test';
import { counted } from '../../src/number';
import it from '../../src/texts/it.json' with { type: 'json' };
import { choiceShowing, shownBy } from '../filter-choices';
import {
  activeOption,
  form,
  namesOf,
  opener,
  openNames,
  sentence,
  themeList,
  themeOption,
  withoutMap,
  word,
} from './filter-forms';
import { tabTo } from './keyboard';
import { expect, expectMap, patience } from './map';

test.describe.configure({ timeout: 4 * patience });
test.use({ contextOptions: { reducedMotion: 'reduce' }, actionTimeout: patience });

const { filter } = it.names;
const { any } = filter.sentence;

const button = (page: Page, theme: 'animal' | 'plant') =>
  page.getByRole('main').getByRole('button', { name: new RegExp(`^${it.themes[theme].name}(?!\\p{L})`, 'u') });

test('a choice made in one form of the filter shows in the other, but a panel left open does not come back', async ({ page }) => {
  test.skip(page.viewportSize()!.width < 500, 'the same at every size');
  const panel = page.getByRole('dialog', { name: filter.title, exact: true });
  await withoutMap(page);
  await openNames(page);
  await opener(page).click();
  await expect(panel).toBeVisible();
  await form(page, 'sentence').press('Space');
  await expect(sentence(page)).toBeVisible();
  await form(page, 'buttons').press('Space');
  await expect(opener(page)).toBeVisible();
  await expect(panel).toBeHidden();

  await form(page, 'sentence').press('Space');
  await word(page, any.themes).click();
  await themeOption(page, 'animal').click();
  await themeOption(page, 'plant').click();
  await page.keyboard.press('Escape');
  await expect(themeList(page)).toBeHidden();
  await expect(sentence(page)).toHaveText(
    'Mostra tutti i luoghi il cui nome parla di animali o parla di piante, e viene da qualsiasi lingua.',
  );

  await form(page, 'buttons').press('Space');
  await expect(sentence(page)).toBeHidden();
  await expect(button(page, 'animal')).toHaveAttribute('aria-pressed', 'true');
  await expect(button(page, 'plant')).toHaveAttribute('aria-pressed', 'true');
  await button(page, 'animal').click();

  await form(page, 'sentence').press('Space');
  await expect(sentence(page)).toHaveText(
    'Mostra tutti i luoghi il cui nome parla di piante, e viene da qualsiasi lingua.',
  );
});

test.describe('in the sentence', () => {
  test.beforeEach(({ page }) => page.addInitScript(() => localStorage.setItem('filter-form', 'sentence')));

  const hashOf = (page: Page) => new URL(page.url()).hash;
  /** The line that says so many names. */
  const line = (page: Page, number: number) =>
    page.getByRole('status').filter({ hasText: number ? counted('it', filter.count, number) : filter.noMatch });
  const removal = (page: Page, name: string) =>
    page.getByRole('button', { name: filter.remove.replace('{value}', name), exact: true });
  const focusedWord = (page: Page) => sentence(page).locator('button[aria-haspopup=listbox]:focus');

  const long = '#theme=animal&theme=plant&theme=event_or_legend&theme=older_place_name&kind=mountain&kind=terrain&language=latin&language=not_known';

  /** Fails when something else would get a press on a middle line of `target`, up to its edges. */
  async function expectNothingOver(target: Locator, at: string) {
    const over = await target.evaluate((element) => {
      const { left, top, width, height } = element.getBoundingClientRect();
      const found = new Set<string>();
      for (let step = 1; step < 40; step++) {
        for (const [x, y] of [
          [left + (width * step) / 40, top + height / 2],
          [left + width / 2, top + (height * step) / 40],
        ] as const) {
          const hit = document.elementFromPoint(x, y);
          if (!element.contains(hit)) found.add(hit?.outerHTML.slice(0, 120) ?? 'outside the window');
        }
      }
      return [...found];
    });
    expect(over, at).toEqual([]);
  }

  test('a value that would show no name can be taken back but not chosen', async ({ page }) => {
    test.skip(page.viewportSize()!.width < 500, 'the same at every size');
    await withoutMap(page);
    const { themes, kinds, languages } = choiceShowing(await namesOf(page), 0);
    const others = `#theme=${themes[0]}&kind=${kinds[0]}`;
    const { inSentence } = it.languageGroups[languages[0] as keyof typeof it.languageGroups];
    await openNames(page, `${others}&language=${languages[0]}`);
    await expect(line(page, 0)).toBeVisible();
    await word(page, inSentence).click();
    const option = page.getByRole('option', { name: inSentence });
    await expect(option).toHaveAccessibleName(/\D0$/);
    await expect(option).not.toHaveAttribute('aria-disabled');

    await option.click();
    await expect(option).toHaveAttribute('aria-selected', 'false');
    await expect(option).toHaveAttribute('aria-disabled', 'true');
    expect(hashOf(page)).toBe(others);

    // Playwright does not click what is disabled, a visitor does.
    await option.click({ force: true });
    await expect(option).toHaveAttribute('aria-selected', 'false');
    expect(hashOf(page)).toBe(others);
  });

  test('the first option takes back all values of its group and no other', async ({ page }) => {
    test.skip(page.viewportSize()!.width < 500, 'the same at every size');
    await withoutMap(page);
    await openNames(page, '#theme=animal&theme=plant&kind=mountain');
    await word(page, it.themes.plant.inSentence).click();
    const first = themeList(page).getByRole('option').first();
    await expect(first).toHaveText(new RegExp(`^${any.themes}$`, 'i'));
    await expect(first).toHaveAttribute('aria-selected', 'false');

    await first.click();
    await expect(first).toHaveAttribute('aria-selected', 'true');
    await expect(themeList(page).getByRole('option', { selected: true })).toHaveCount(1);
    expect(hashOf(page)).toBe('#kind=mountain');
    await expect(sentence(page)).toHaveText(
      'Mostra le montagne il cui nome parla di qualsiasi cosa, e viene da qualsiasi lingua.',
    );
  });

  const animals = it.themes.animal.inSentence;
  test('its cross, its word, a press on the map and a focus elsewhere close the list', async ({ page }) => {
    // Once the map is drawn, a press on it moves the focus too, which alone would close the list.
    await withoutMap(page);
    await openNames(page, '#theme=animal');
    for (const [way, close, focusReturns] of [
      ['its cross', () => page.getByRole('button', { name: it.names.close, exact: true }).click(), true],
      ['its word', () => word(page, animals).click(), true],
      ['a press on the map', () => page.mouse.click(page.viewportSize()!.width - 35, 300), false],
      ['a focus elsewhere', () => page.getByRole('link', { name: it.frame.allPages, exact: true }).focus(), false],
    ] as const) {
      await word(page, animals).click();
      await expect(themeList(page)).toBeVisible();

      await close();
      await expect(themeList(page), way).toBeHidden();
      await expect(word(page, animals), way).toHaveAttribute('aria-expanded', 'false');
      if (focusReturns) await expect(word(page, animals), way).toBeFocused();
      expect(hashOf(page), way).toBe('#theme=animal');
    }
  });

  test('after a removal the focus is on a word of the sentence', async ({ page }) => {
    test.skip(page.viewportSize()!.width < 500, 'the same at every size');
    await withoutMap(page);
    await openNames(page, '#theme=animal&theme=plant&kind=mountain');
    for (const theme of ['plant', 'animal'] as const) {
      await removal(page, it.themes[theme].name).press('Enter');
      await expect(removal(page, it.themes[theme].name)).toHaveCount(0);
      await expect(focusedWord(page)).toHaveCount(1);
    }
    expect(hashOf(page)).toBe('#kind=mountain');

    await page.getByRole('main').getByRole('button', { name: filter.showAll, exact: true }).press('Enter');
    await expect(word(page, any.kinds)).toBeVisible();
    await expect(focusedWord(page)).toHaveCount(1);
    expect(hashOf(page)).toBe('');
  });

  test('the keyboard alone opens the list of a word, moves in it, chooses and closes it', async ({ page }) => {
    test.skip(page.viewportSize()!.width < 500, 'the same at every size');
    await withoutMap(page);
    await openNames(page, '#theme=animal');
    const options = themeList(page).getByRole('option');
    const active = () => activeOption(page);
    await tabTo(page, word(page, animals));
    // Held down, the key that opens the list chooses nothing in it.
    await page.keyboard.down('Enter');
    await expect.poll(active).toBe(await themeOption(page, 'animal').textContent());
    await page.keyboard.down('Enter');
    await page.keyboard.up('Enter');
    await expect(themeOption(page, 'animal')).toHaveAttribute('aria-selected', 'true');
    expect(hashOf(page)).toBe('#theme=animal');

    for (const [key, at] of [
      ['End', -1],
      ['ArrowUp', -2],
      ['Home', 0],
      ['ArrowDown', 1],
    ] as const) {
      await page.keyboard.press(key);
      await expect.poll(active, key).toBe(await options.nth(at).textContent());
    }
    await page.keyboard.press('Enter');
    // The list stays, so that a second value can follow.
    await expect(options.nth(1)).toHaveAttribute('aria-selected', 'true');

    await page.keyboard.press('Escape');
    await expect(themeList(page)).toBeHidden();
    await expect(focusedWord(page)).toHaveCount(1);
  });

  test('no touch area of the sentence lies over another button', async ({ page }) => {
    await withoutMap(page);
    await openNames(page, long);
    await page.evaluate(() => document.fonts.ready);
    const buttons = sentence(page).getByRole('button');
    // Eight words, each with its cross.
    await expect(buttons).toHaveCount(16);
    const covered = await buttons.evaluateAll((all) =>
      all.flatMap((button) => {
        button.scrollIntoView({ block: 'center' });
        const { left, right, top, bottom } = button.getBoundingClientRect();
        const others = new Set<string>();
        for (let x = left + 1; x < right - 1; x += 3) {
          for (let y = top + 1; y < bottom - 1; y++) {
            const other = document.elementFromPoint(x, y)?.closest('button');
            if (other && other !== button) others.add(`${other.textContent || other.ariaLabel}`);
          }
        }
        return [...others].map((other) => `${other} over ${button.textContent || button.ariaLabel}`);
      }),
    );
    expect(covered).toEqual([]);
  });

  test('a choice in the list shows in a long sentence, with its number', async ({ page }) => {
    await withoutMap(page);
    const names = await namesOf(page);
    const themes = ['animal', 'plant', 'event_or_legend', 'older_place_name'];
    const others = { kinds: ['mountain', 'terrain'], languages: ['latin', 'not_known'] };
    // A theme without a name there cannot be chosen.
    const added = (Object.keys(it.themes) as (keyof typeof it.themes)[]).find(
      (theme) => !themes.includes(theme) && shownBy(names, { ...others, themes: [theme] }),
    )!;
    await openNames(page, long);
    await word(page, animals).click();
    await themeOption(page, added).click();

    await expect(word(page, it.themes[added].inSentence)).toBeInViewport({ ratio: 1 });
    await expect(line(page, shownBy(names, { ...others, themes: [...themes, added] }))).toBeInViewport({ ratio: 1 });
  });

  test('the open list leaves room for the map and its buttons', async ({ page }) => {
    const own = page.viewportSize()!;
    const isWide = own.width > 860;
    await openNames(page, long);
    await expectMap(page);
    await word(page, animals).click();
    await expect(themeList(page)).toBeVisible();

    // The last two are phones on their side.
    for (const size of isWide ? [own] : [own, { width: 844, height: 390 }, { width: 568, height: 320 }]) {
      await page.setViewportSize(size);
      const at = `at ${size.width}x${size.height}`;
      for (const name of [it.names.map.closer, it.names.map.farther, it.names.map.wholeValley, it.names.close]) {
        await expectNothingOver(page.getByRole('button', { name, exact: true }), at);
      }
      await expectNothingOver(page.getByRole('link', { name: '© OpenStreetMap', exact: true }), at);
    }
    if (isWide) {
      const [list, map] = await Promise.all([themeList(page).boundingBox(), page.getByRole('main').boundingBox()]);
      expect(list!.width / map!.width).toBeLessThan(0.5);
    }
  });

  test('a long sentence does not hide that the map failed', async ({ page }) => {
    await page.route('**/data/heights.bin', (route) => route.abort());
    await page.clock.install();
    await openNames(page, long);
    // Passes over the pauses between the requests.
    await expect(async () => {
      await page.clock.fastForward(4000);
      await expect(page.getByRole('alert')).toHaveText(it.names.map.failed, { timeout: 250 });
    }).toPass();

    const own = page.viewportSize()!;
    // Phones on their side and pages enlarged up to 400 %.
    const others = [[844, 390], [568, 320], [480, 300], [320, 256]].map(([width, height]) => ({ width: width!, height: height! }));
    for (const size of own.width > 860 ? [own] : [own, ...others]) {
      await page.setViewportSize(size);
      await expectNothingOver(page.getByRole('alert'), `at ${size.width}x${size.height}`);
    }
  });

  test('a word cut by the end of the sentence and the button below keep apart', async ({ page }) => {
    test.skip(page.viewportSize()!.width > 860, 'sizes for the other screens');
    await withoutMap(page);
    await openNames(page, `${long}&theme=water&theme=person&kind=water&language=french`);
    await page.evaluate(() => document.fonts.ready);
    const showAll = await page.getByRole('button', { name: filter.showAll, exact: true }).elementHandle();

    for (const size of [{ width: 844, height: 390 }, { width: 320, height: 568 }]) {
      await page.setViewportSize(size);
      const at = `at ${size.width}x${size.height}`;
      const { moved, wrong } = await sentence(page).evaluate((text, showAll) => {
        const wrong = new Set<string>();
        const last = text.scrollHeight - text.clientHeight;
        for (let scroll = 0; scroll <= last; scroll += 5) {
          text.scrollTop = scroll;
          const end = text.getBoundingClientRect().bottom;
          for (const button of [...text.querySelectorAll('button'), showAll!]) {
            const { left, right, top, bottom } = button.getBoundingClientRect();
            // Without the pixel at the border, which the browser may give to either side.
            const [from, to] = button === showAll ? [top + 1, top + 12] : [Math.max(top, end - 12), Math.min(bottom, end - 1)];
            for (let y = from + 0.5; y < to; y++) {
              for (let x = left + 2; x < right; x += 8) {
                const hit = document.elementFromPoint(x, y)!;
                if (button === showAll ? text.contains(hit) : showAll!.contains(hit)) wrong.add(`press on ${button.textContent || button.ariaLabel}`);
              }
            }
          }
        }
        return { moved: last, wrong: [...wrong] };
      }, showAll);
      // Otherwise no word is cut.
      expect(moved, at).toBeGreaterThan(20);
      expect(wrong, at).toEqual([]);
    }
  });

  // French has the longest words for "any", which wrap on every screen.
  test('the comma and the full stop stand right behind their words', async ({ page }) => {
    for (const size of [page.viewportSize()!, { width: 320, height: 568 }]) {
      await page.setViewportSize(size);
      await page.goto('/fr/noms-et-origines/');
      const text = page.locator('.sentence p');
      await expect(text).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const gaps = await text.evaluate((text) => {
        const found: number[] = [];
        const part = document.createRange();
        const walker = document.createTreeWalker(text, NodeFilter.SHOW_TEXT);
        let before = new DOMRect();
        while (walker.nextNode()) {
          part.selectNodeContents(walker.currentNode);
          const boxes = [...part.getClientRects()];
          const [box] = boxes as [DOMRect];
          if (/^[,.]/.test(walker.currentNode.textContent!)) found.push(Math.hypot(box.left - before.right, box.bottom - before.bottom));
          before = boxes.at(-1)!;
        }
        return found;
      });
      expect(gaps, `at ${size.width} px`).toHaveLength(2);
      expect(Math.max(...gaps), `pixels before a sign at ${size.width} px`).toBeLessThan(4);
    }
  });

  test('the sentence and its open list have no fault that axe finds', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'axe reads the same in every browser');
    await withoutMap(page);
    await openNames(page, '#theme=animal&kind=mountain');
    await word(page, any.languages).click();
    await expect(page.getByRole('listbox')).toBeVisible();
    const { violations } = await new AxeBuilder({ page }).include('main').analyze();
    expect(violations).toEqual([]);
  });
});
