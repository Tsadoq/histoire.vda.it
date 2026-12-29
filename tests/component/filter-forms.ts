import type { Page } from '@playwright/test';
import type { FilterNames } from '../../src/names/filter';
import it from '../../src/texts/it.json' with { type: 'json' };
import { address, expect } from './map';

const { filter } = it.names;

const main = (page: Page) => page.getByRole('main');

/** Never answered: the map then neither starts nor says that it failed. */
export const withoutMap = (page: Page) => page.route('**/data/heights.bin', () => {});

export const namesOf = async (page: Page): Promise<FilterNames> =>
  (await page.request.get('/data/names.json')).json();

export async function openNames(page: Page, chosen = '') {
  await page.goto(address + chosen);
  // Before that, the page has no program that could answer a key.
  await expect(form(page, 'buttons')).toBeVisible();
}

/** One side of the switch between the two forms of the filter. */
export const form = (page: Page, name: 'buttons' | 'sentence') =>
  main(page).getByRole('radio', { name: filter.form[name], exact: true });

/** The button that opens the panel of the other form. */
export const opener = (page: Page) => main(page).getByRole('button', { name: new RegExp(`^${filter.open}\\b`) });

export const sentence = (page: Page) =>
  main(page)
    .getByRole('paragraph')
    .filter({ hasText: /^\s*Mostra .* il cui nome / });

/** A word of the sentence that can be changed. */
export const word = (page: Page, text: string) => sentence(page).getByRole('button', { name: text, exact: true });

/** The list that a word about the theme opens. */
export const themeList = (page: Page) => page.getByRole('listbox', { name: filter.headings.themes, exact: true });

/** A theme in that list, by its name or by its words in the sentence; a number may follow. */
export const themeOption = (page: Page, theme: keyof typeof it.themes) => {
  const { name, inSentence } = it.themes[theme];
  return themeList(page).getByRole('option', { name: new RegExp(`^(${name}|${inSentence})(?!\\p{L})`, 'iu') });
};

/** The option where the keyboard is. It has the focus itself, or the list has it and names the option. */
export const activeOption = (page: Page) =>
  page.evaluate(() => {
    const focused = document.activeElement!;
    const named = document.getElementById(focused.getAttribute('aria-activedescendant') ?? '');
    return (named ?? focused.closest('[role=option]'))?.textContent;
  });
