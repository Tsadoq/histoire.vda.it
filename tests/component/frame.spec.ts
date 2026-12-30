import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { languages, type Language } from '../../src/languages';
import en from '../../src/texts/en.json' with { type: 'json' };
import fr from '../../src/texts/fr.json' with { type: 'json' };
import it from '../../src/texts/it.json' with { type: 'json' };
import { tabTo } from './keyboard';

// Without a graphics card, a busy machine can take many seconds to show the first frame of the map.
const patience = 30_000;
test.describe.configure({ timeout: 3 * patience });

const texts = { it, fr, en };
const names = 'noms-et-origines/';
const paths = ['', names, 'credits/', '404.html'];
const mail = 'mail@histoire.vda.it';

const link = (page: Page, name: string) => page.getByRole('link', { name, exact: true });

/** The link to `other` in the language switch of a page in `language`. */
const switchTo = (page: Page, language: Language, other: Language) =>
  page
    .getByRole('navigation', { name: texts[language].frame.languageSwitch, exact: true })
    .getByRole('link', { name: texts[other].frame.languageName, exact: true });

/** Fails when `target` is not whole on the screen or something lies over it. */
async function expectInReach(target: Locator) {
  await expect(target).toBeInViewport({ ratio: 1, timeout: patience });
  // A trial does all the checks of a click, such as what lies on top, without the click.
  await target.click({ trial: true, timeout: patience });
}

const { frame } = it;

test('the credits lead to the same page in the other languages, each with its title and its text', async ({ page }) => {
  await page.goto('/it/credits/');
  for (const [language, other] of [['it', 'fr'], ['fr', 'en'], ['en', 'it']] as const) {
    const { frame, credits } = texts[language];
    await expect(page).toHaveTitle(`${frame.credits} | ${frame.siteTitle}`);
    await expect(page.getByRole('main')).toContainText(credits.intro);
    await expect(page.getByRole('navigation', { name: frame.languageSwitch }).getByRole('link')).toHaveCount(2);
    await switchTo(page, language, other).click();

    await expect(page).toHaveURL(`/${other}/credits/`);
    await expect(page.locator('html')).toHaveAttribute('lang', other);
  }
});

test('on the page of the map, every link of the frame is in reach of the keyboard', async ({ page }) => {
  const address = `/it/${names}`;
  const mailLink = page.getByRole('contentinfo').getByRole('link', { name: mail });
  const home = link(page, frame.allPages);
  const credits = link(page, frame.credits);

  for (const target of [mailLink, credits, switchTo(page, 'it', 'fr'), switchTo(page, 'it', 'en'), home]) {
    await page.goto(address);
    await tabTo(page, target);

    await expectInReach(target);
    await expect(target).toHaveCSS('outline-style', 'solid');
  }
  await expect(mailLink).toHaveAttribute('href', `mailto:${mail}`);

  await credits.press('Enter');
  await expect(page).toHaveURL('/it/credits/');

  await page.goto(address);
  await home.press('Enter');
  await expect(page).toHaveURL('/it/');
});

test('the credits pass the accessibility rules', async ({ page }) => {
  await page.goto('/it/credits/');
  // Without the frame there would be nothing to judge.
  await expect(link(page, frame.credits)).toBeVisible();

  const { violations, incomplete } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'cat.aria', 'cat.name-role-value'])
    .analyze();

  const faults = (results: typeof violations) =>
    results.flatMap(({ id, nodes }) => nodes.map(({ html }) => `${id}: ${html}`));
  expect(faults(violations)).toEqual([]);
  // Text over a picture cannot be judged by axe; this page has none.
  expect(faults(incomplete.filter(({ id }) => id === 'color-contrast'))).toEqual([]);
});

test('no page scrolls sideways on the narrowest phone', { tag: '@phone' }, async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });

  for (const language of languages) {
    for (const path of paths) {
      await page.goto(`/${language}/${path}`);
      await page.evaluate(() => document.fonts.ready);
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `/${language}/${path}`).toBe(320);
    }
  }
});

test('the switch on the full screen keeps the part of the address after #', { tag: '@phone' }, async ({ page }) => {
  await page.goto(`/it/${names}#nom=vda-00014&theme=animal`);
  await switchTo(page, 'it', 'fr').click();
  await expect(page).toHaveURL(`/fr/${names}#nom=vda-00014&theme=animal`);
  // The new page's script must have run before the key press.
  await page.waitForLoadState();

  // The page writes its state there while the visitor uses it, and no event tells of that.
  const state = '#nom=vda-00015&theme=animal';
  await page.evaluate((hash) => history.replaceState(null, '', hash), state);
  await switchTo(page, 'fr', 'en').press('Enter');
  await expect(page).toHaveURL(`/en/${names}${state}`);
});
