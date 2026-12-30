import { test, type Page } from '@playwright/test';
import { expect, expectMap, patience } from '../component/map';
import { texts } from '../component/name-list';
import { expectNoFault } from './axe';
import { cardNamed, servedNames } from './site';

test.describe.configure({ timeout: 4 * patience });
test.use({ contextOptions: { reducedMotion: 'reduce' }, actionTimeout: patience });

const address = '/fr/noms-et-origines/';
const { home, names } = texts.fr;
const { filter, list, search, card } = names;

test('the home page has no fault that axe finds, whatever the visitor has scrolled to', async ({ page }) => {
  await page.goto('/fr/');
  await page.evaluate(() => document.fonts.ready);
  await expectNoFault(page, 'the start');
  for (const { title } of Object.values(home.pages)) {
    const dot = page.getByRole('navigation', { name: home.scenes, exact: true }).getByRole('link', { name: title, exact: true });
    await dot.press('Enter');
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeInViewport({ ratio: 1 });
    await expectNoFault(page, title);
  }
  const last = page.getByText(home.upcoming.fair, { exact: true });
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport();
  await expectNoFault(page, 'the end');
});

const main = (page: Page) => page.getByRole('main');
const panel = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true });

/** Opens each panel of the map; the sentence comes last, because it takes the place of the button of the filter. */
const panels: Record<string, (page: Page) => Promise<void>> = {
  'no panel': async (page) => {
    await expect(main(page).getByRole('button', { name: filter.open })).toBeVisible();
  },
  'the results of a search': async (page) => {
    await main(page).getByRole('combobox', { name: search.label, exact: true }).fill('mont');
    await expect(page.getByRole('option').first()).toBeVisible();
  },
  'the panel of the filter': async (page) => {
    await main(page).getByRole('button', { name: filter.open }).click();
    await expect(panel(page, filter.title)).toBeVisible();
  },
  'the list of names': async (page) => {
    await main(page).getByRole('button', { name: list.open, exact: true }).click();
    await expect(panel(page, list.title).getByRole('listitem').first()).toBeVisible();
  },
  'the sentence and one of its lists': async (page) => {
    await main(page).getByRole('radio', { name: filter.form.sentence, exact: true }).press('Space');
    await main(page).getByRole('button', { name: filter.sentence.any.themes, exact: true }).click();
    await expect(page.getByRole('listbox', { name: filter.headings.themes, exact: true })).toBeVisible();
  },
};

// One test for all, because the map takes long to draw without a graphics card.
test('the map has no fault that axe finds, with each panel', async ({ page }) => {
  await page.goto(address);
  await expectMap(page);
  for (const [name, open] of Object.entries(panels)) {
    await open(page);
    await expectNoFault(page, name);
    // The first closes the results of a search, the second empties the field.
    for (let presses = 0; presses < 2; presses++) await page.keyboard.press('Escape');
  }
});

const views = ['explanation', 'related', 'cut'] as const;

test('the card has no fault that axe finds, in each view', { tag: '@phone' }, async ({ page }) => {
  const { id, name, height, agreement, words } = await servedNames(page);
  // Its card also has the buttons that lead from one explanation to the next.
  const row = id.findIndex((_, at) => height[at] && words.agreement[agreement[at]!] === 'conflicting');
  await page.goto(`${address}#nom=${id[row]}`);
  await expectMap(page);
  const opened = cardNamed(page, name[row]!);
  await expect(opened.locator('.card-text').first()).toBeVisible();
  for (const view of views) {
    const button = opened.getByRole('button', { name: card.views[view], exact: true });
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    if (view === 'related') await expect(opened.locator('.card-message')).toBeVisible();
    if (view === 'cut') await expect(opened.getByRole('slider')).toBeVisible();
    await expectNoFault(page, view);
  }
});
