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

const alwaysThere = (page: Page, language: Language) => [
  link(page, texts[language].frame.credits),
  ...languages
    .filter((other) => other !== language)
    .map((other) => switchTo(page, language, other)),
];

/** Fails when `target` is not whole on the screen or something lies over it. */
async function expectInReach(target: Locator) {
  await expect(target).toBeInViewport({ ratio: 1, timeout: patience });
  // A trial does all the checks of a click, such as what lies on top, without the click.
  await target.click({ trial: true, timeout: patience });
}

/** Puts a panel over the whole page content, as large and as far in front as any could be. */
async function openPanel(page: Page) {
  await page.locator('main').evaluate((main) => {
    const panel = document.createElement('section');
    panel.style.cssText = 'position: fixed; inset: 0; z-index: 1000; background: white';
    const button = document.createElement('button');
    button.textContent = 'x';
    panel.append(button);
    main.append(panel);
    button.focus();
  });
}

/** The title in the tab of the browser. */
const titleOf = (language: Language, path: string) => {
  const { frame, home, notFound } = texts[language];
  const own = { [names]: home.pages.names.title, 'credits/': frame.credits, '404.html': notFound.title }[path];
  return own ? `${own} | ${frame.siteTitle}` : frame.siteTitle;
};

/** A text that only the page itself has. */
const textOf = (language: Language, path: string) => {
  const { credits, home, names: words, notFound } = texts[language];
  return { [names]: words.search.label, 'credits/': credits.intro, '404.html': notFound.text }[path] ?? home.upcoming.fair;
};

const { frame } = it;

for (const path of paths) {
  const address = `/it/${path}`;

  test(`${address} leads to the same page in the other languages, each with its title and its text`, async ({ page }) => {
    await page.goto(address);
    for (const [language, other] of [['it', 'fr'], ['fr', 'en'], ['en', 'it']] as const) {
      await expect(page).toHaveTitle(titleOf(language, path));
      await expect(page.getByRole('main')).toContainText(textOf(language, path));
      await expect(page.getByRole('navigation', { name: texts[language].frame.languageSwitch }).getByRole('link')).toHaveCount(2);
      await switchTo(page, language, other).click();

      // The server answers `404.html` at the address without the ending.
      await expect(page).toHaveURL(`/${other}/${path.replace('.html', '')}`);
      await expect(page.locator('html')).toHaveAttribute('lang', other);
    }
  });

  test(`${address} has every link of its frame in reach of the keyboard`, async ({ page }) => {
    const mailLink = page.getByRole('contentinfo').getByRole('link', { name: mail });
    const home = link(page, frame.allPages);

    for (const target of [mailLink, ...alwaysThere(page, 'it'), ...(path ? [home] : [])]) {
      await page.goto(address);
      await tabTo(page, target);

      await expectInReach(target);
      await expect(target).toHaveCSS('outline-style', 'solid');
    }
    await expect(mailLink).toHaveAttribute('href', `mailto:${mail}`);

    await link(page, frame.credits).press('Enter');
    await expect(page).toHaveURL('/it/credits/');

    await page.goto(address);
    // The home page has no link to itself.
    await expect(home).toHaveCount(path ? 1 : 0);
    if (path) await home.press('Enter');
    await expect(page).toHaveURL('/it/');
  });

  test(`${address} passes the accessibility rules`, async ({ page }) => {
    await page.goto(address);
    // Without the frame there would be nothing to judge.
    await expect(link(page, frame.credits)).toBeVisible();

    const { violations, incomplete } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'cat.aria', 'cat.name-role-value'])
      .analyze();

    const faults = (results: typeof violations) =>
      results.flatMap(({ id, nodes }) => nodes.map(({ html }) => `${id}: ${html}`));
    expect(faults(violations)).toEqual([]);
    // Text over a picture cannot be judged by axe; these pages have none.
    if (path === 'credits/' || path === '404.html') {
      expect(faults(incomplete.filter(({ id }) => id === 'color-contrast'))).toEqual([]);
    }
  });
}

test('the 404 page says what is wrong', async ({ page }) => {
  await page.goto('/it/404.html');

  await expect(page.getByRole('heading', { level: 1, name: it.notFound.title, exact: true })).toBeInViewport();
  await expect(page.getByText(it.notFound.text, { exact: true })).toBeInViewport();
});

test('the map fills the screen above a foot of one row in every language', async ({ page }) => {
  const { width, height } = page.viewportSize()!;

  for (const size of [{ width, height }, { width: 360, height: 640 }]) {
    await page.setViewportSize(size);
    for (const language of languages) {
      await page.goto(`/${language}/${names}`);
      await page.evaluate(() => document.fonts.ready);

      const main = (await page.locator('main').boundingBox())!;
      expect(main, language).toMatchObject({ x: 0, y: 0, width: size.width });
      expect(size.height - main.height, `foot in ${language}`).toBeLessThan(50);

      // Between the links of the header, the map takes the mouse.
      const hit = await page.evaluate((x) => document.elementFromPoint(x, 30)?.closest('main, header')?.localName, size.width / 2);
      expect(hit).toBe('main');
    }
  }
});

test('no page scrolls sideways on the narrowest phone', async ({ page }) => {
  test.skip(page.viewportSize()!.width > 500, 'the window has a size of its own here');
  await page.setViewportSize({ width: 320, height: 568 });

  for (const language of languages) {
    for (const path of paths) {
      await page.goto(`/${language}/${path}`);
      await page.evaluate(() => document.fonts.ready);
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `/${language}/${path}`).toBe(320);
    }
  }
});

test('a panel on the map leaves the credits and the languages on the screen', async ({ page }) => {
  await page.goto(`/it/${names}`);
  await openPanel(page);
  for (const target of alwaysThere(page, 'it')) await expectInReach(target);
  await tabTo(page, link(page, frame.credits));
});

test('the switch on the full screen keeps the part of the address after #', async ({ page }) => {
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

test('a language opened in a new tab or from the menu keeps the part of the address after #', async ({ page, context, browserName }) => {
  await page.goto(`/it/${names}`);
  await page.evaluate(() => history.replaceState(null, '', '#nom=I%C5%93t&theme=animal'));

  // The menu itself is out of a test's reach; its "open in a new tab" takes the address of the link.
  await switchTo(page, 'it', 'fr').hover();
  await page.mouse.down({ button: 'right' });
  await expect(switchTo(page, 'it', 'fr')).toHaveAttribute('href', new RegExp(`/fr/${names}#nom=I%C5%93t&theme=animal$`));
  // Playwright's WebKit opens no tab for a click with the middle button.
  if (browserName === 'webkit') return;

  await page.mouse.up({ button: 'right' });
  const state = '#nom=vda-00015&theme=animal';
  await page.evaluate((hash) => history.replaceState(null, '', hash), state);
  const opened = context.waitForEvent('page');
  await switchTo(page, 'it', 'fr').click({ button: 'middle' });
  await expect(await opened).toHaveURL(`/fr/${names}${state}`);
});
