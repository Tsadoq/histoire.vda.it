import { expect, test } from '@playwright/test';
import fr from '../../src/texts/fr.json' with { type: 'json' };
import it from '../../src/texts/it.json' with { type: 'json' };

test('the language switch keeps the open name', async ({ page }) => {
  await page.goto('/it/noms-et-origines/#nom=vda-00014');
  await page
    .getByRole('navigation', { name: it.frame.languageSwitch, exact: true })
    .getByRole('link', { name: fr.frame.languageName, exact: true })
    .click();

  await expect(page).toHaveURL('/fr/noms-et-origines/#nom=vda-00014');
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
});
