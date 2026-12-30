import { test, type Page } from '@playwright/test';
import fr from '../../src/texts/fr.json' with { type: 'json' };
import it from '../../src/texts/it.json' with { type: 'json' };
import { withoutMap } from '../component/filter-forms';
import { address, expect, patience } from '../component/map';

test.describe.configure({ timeout: 4 * patience });
test.use({ actionTimeout: patience, navigationTimeout: patience });

async function openNames(page: Page) {
  // `click` can scroll the page before it presses, and the way back would lead to that place.
  await page.getByRole('link', { name: it.home.pages.names.button, exact: true }).dispatchEvent('click');
  await page.waitForURL(`**${address}`);
}

const allPages = (page: Page, text = it.frame.allPages) => page.getByRole('link', { name: text, exact: true });

test('"All pages" leads back past the open cards to the same place of the home page, and forward to them again', async ({ page }) => {
  const card = (name: string) => page.getByRole('main').getByRole('region', { name, exact: true });
  /** Through the search, which makes a step in the history as every way to a card does. */
  const openCard = async (name: string) => {
    await page.getByRole('combobox', { name: it.names.search.label, exact: true }).fill(name);
    await page.getByRole('option').filter({ has: page.getByText(name, { exact: true }) }).first().click();
    await expect(card(name)).toBeVisible();
  };

  await withoutMap(page);
  await page.goto('/it/');
  await page.evaluate(() => scrollTo({ top: 160, behavior: 'instant' }));
  await openNames(page);
  await openCard('Courmayeur');
  await openCard('Cogne');
  await page.goBack();
  await expect(card('Courmayeur')).toBeVisible();
  await page.goForward();
  await expect(card('Cogne')).toBeVisible();

  await allPages(page).click();
  await page.waitForURL('**/it/');
  await expect
    .poll(async () => Math.abs((await page.evaluate(() => scrollY)) - 160), 'distance from the former place')
    .toBeLessThanOrEqual(2);

  // One step at a time: first the page as it opened, then its cards.
  await page.goForward();
  await page.waitForURL(`**${address}`);
  await expect(page.locator('astro-island[ssr]')).toHaveCount(0);
  await expect(page.getByRole('main').getByRole('region')).toHaveCount(0);
  await page.goForward();
  await expect(card('Courmayeur')).toBeVisible();
  await page.goForward();
  await expect(card('Cogne')).toBeVisible();
});

test('"All pages" leads to the home page also when the visitor did not come from there', async ({ page }) => {
  await withoutMap(page);
  await page.goto('/it/credits/');
  await page.goto(address);
  await allPages(page).click();
  await page.waitForURL('**/it/');

  await openNames(page);
  await page.getByRole('link', { name: 'Français', exact: true }).click();
  await page.waitForURL('**/fr/noms-et-origines/');
  await allPages(page, fr.frame.allPages).click();
  await page.waitForURL('**/fr/');
});
