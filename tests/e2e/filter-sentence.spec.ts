import { test } from '@playwright/test';
import it from '../../src/texts/it.json' with { type: 'json' };
import {
  activeOption,
  form,
  opener,
  openNames,
  sentence,
  themeList,
  themeOption,
  word,
} from '../component/filter-forms';
import { tabTo } from '../component/keyboard';
import { expect, patience } from '../component/map';

test.describe.configure({ timeout: 4 * patience });
test.use({ contextOptions: { reducedMotion: 'reduce' }, actionTimeout: patience });

test('the page opens with the form of the filter that the visitor used last', async ({ page, browser }) => {
  await openNames(page);
  await expect(opener(page)).toBeVisible();
  await form(page, 'sentence').press('Space');
  await expect(sentence(page)).toBeVisible();

  await page.reload();
  await expect(sentence(page)).toBeVisible();
  await expect(form(page, 'sentence')).toBeChecked();
  await expect(opener(page)).toBeHidden();

  const otherProfile = await browser.newContext();
  const newcomer = await otherProfile.newPage();
  await openNames(newcomer);
  await expect(opener(newcomer)).toBeVisible();
  await expect(form(newcomer, 'buttons')).toBeChecked();
  await expect(sentence(newcomer)).toBeHidden();
  await otherProfile.close();
});

test('the keyboard changes a word of the sentence', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('filter-form', 'sentence'));
  await openNames(page);
  const anything = word(page, it.names.filter.sentence.any.themes);
  await expect(anything).toHaveAttribute('aria-expanded', 'false');

  await tabTo(page, anything);
  await page.keyboard.press('Enter');
  await expect(themeList(page)).toBeVisible();
  await expect(anything).toHaveAttribute('aria-expanded', 'true');

  const animals = themeOption(page, 'animal');
  const wanted = await animals.textContent();
  for (let at = 0, last = await themeList(page).getByRole('option').count(); at < last; at++) {
    const before = await activeOption(page);
    if (before === wanted) break;
    await page.keyboard.press('ArrowDown');
    await expect.poll(() => activeOption(page)).not.toBe(before);
  }
  await page.keyboard.press('Enter');
  await expect(animals).toHaveAttribute('aria-selected', 'true');
  await expect(sentence(page)).toHaveText(
    'Mostra tutti i luoghi il cui nome parla di animali, e viene da qualsiasi lingua.',
  );
  // The list stays, so that a second value can follow.
  await expect(themeList(page)).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(themeList(page)).toBeHidden();
  await expect(word(page, it.themes.animal.inSentence)).toBeFocused();
});
