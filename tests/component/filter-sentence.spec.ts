import { test, type Page } from '@playwright/test';
import { counted } from '../../src/number';
import it from '../../src/texts/it.json' with { type: 'json' };
import { shownBy } from '../filter-choices';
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
import { expect, patience } from './map';

test.describe.configure({ timeout: 4 * patience });
test.use({ contextOptions: { reducedMotion: 'reduce' }, actionTimeout: patience });

const { filter } = it.names;
const { any } = filter.sentence;

const button = (page: Page, theme: 'animal' | 'plant') =>
  page.getByRole('main').getByRole('button', { name: new RegExp(`^${it.themes[theme].name}(?!\\p{L})`, 'u') });

test('a choice made in one form of the filter shows in the other, but a panel left open does not come back', async ({ page }) => {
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
    page.getByRole('status').filter({ hasText: counted('it', filter.count, number) });
  const focusedWord = (page: Page) => sentence(page).locator('button[aria-haspopup=listbox]:focus');

  const long = '#theme=animal&theme=plant&theme=event_or_legend&theme=older_place_name&kind=mountain&kind=terrain&language=latin&language=not_known';

  const animals = it.themes.animal.inSentence;
  test('the keyboard alone opens the list of a word, moves in it, chooses and closes it', async ({ page }) => {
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

  test('a choice in the list shows in a long sentence, with its number', { tag: '@phone' }, async ({ page }) => {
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

});
