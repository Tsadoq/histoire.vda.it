import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { languages, type Language } from '../../src/languages';
import en from '../../src/texts/en.json' with { type: 'json' };
import fr from '../../src/texts/fr.json' with { type: 'json' };
import it from '../../src/texts/it.json' with { type: 'json' };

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

async function tabTo(page: Page, target: Locator) {
  await expect(target).toHaveCount(1);
  // As in Safari on a Mac, where Tab alone passes over links.
  const key = test.info().project.use.browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab';
  for (let presses = 0; presses < 100; presses++) {
    await page.keyboard.press(key);
    if (await target.evaluate((element) => element === document.activeElement)) return;
  }
  throw new Error(`${key} does not reach ${target}`);
}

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

for (const language of languages) {
  const { frame } = texts[language];

  for (const path of paths) {
    const address = `/${language}/${path}`;

    test(`${address} leads to the same page in the other languages`, async ({ page }) => {
      for (const other of languages.filter((code) => code !== language)) {
        await page.goto(address);
        await expect(page.getByRole('navigation', { name: frame.languageSwitch }).getByRole('link')).toHaveCount(2);
        await switchTo(page, language, other).click();

        // The server answers `404.html` at the address without the ending.
        await expect(page).toHaveURL(`/${other}/${path.replace('.html', '')}`);
        await expect(page.locator('html')).toHaveAttribute('lang', other);
      }
    });

    test(`${address} has every link of its frame in reach of the keyboard`, async ({ page }) => {
      const mailLink = page.getByRole('contentinfo').getByRole('link', { name: mail });

      const targets = [mailLink, ...alwaysThere(page, language)];
      if (path) targets.push(link(page, frame.allPages));

      for (const target of targets) {
        await page.goto(address);
        await tabTo(page, target);

        await expectInReach(target);
        await expect(target).toHaveCSS('outline-style', 'solid');
        await expect(target).toHaveCSS('outline-width', '3px');
        await expect(target).toHaveCSS('outline-color', 'rgb(200, 16, 46)');
      }
      await expect(mailLink).toHaveAttribute('href', `mailto:${mail}`);

      await page.goto(address);
      const look = (target: Locator) =>
        target.evaluate((element) => {
          const { color, fontWeight, minHeight, padding, textDecorationLine } = getComputedStyle(element);
          return { color, fontWeight, minHeight, padding, textDecorationLine };
        });
      expect(await look(mailLink)).toEqual(await look(link(page, frame.credits)));

      await link(page, frame.credits).press('Enter');
      await expect(page).toHaveURL(`/${language}/credits/`);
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

  for (const path of [names, 'credits/', '404.html']) {
    test(`/${language}/${path} leads home`, async ({ page }) => {
      await page.goto(`/${language}/${path}`);
      await link(page, frame.allPages).click();

      await expect(page).toHaveURL(`/${language}/`);
    });
  }

  test(`/${language}/ has no link to itself`, async ({ page }) => {
    await page.goto(`/${language}/`);
    await expect(link(page, frame.credits)).toBeVisible();
    await expect(link(page, frame.allPages)).toHaveCount(0);
  });

  test(`/${language}/404.html says what is wrong, between the header and the foot`, async ({ page }) => {
    const { title, text } = texts[language].notFound;
    await page.goto(`/${language}/404.html`);

    await expect(page.getByRole('heading', { level: 1, name: title, exact: true })).toBeInViewport();
    await expect(page.getByText(text, { exact: true })).toBeInViewport();

    const header = (await page.getByRole('banner').boundingBox())!;
    expect(header.y).toBe(0);
    expect(header.height).toBeLessThan(100);
    // The link, because the box of the foot reaches the bottom also when its content does not.
    const credits = (await link(page, frame.credits).boundingBox())!;
    expect(credits.y + credits.height).toBeGreaterThan(page.viewportSize()!.height - 100);
  });

  test(`/${language}/${names} fills the screen above a foot of one row`, async ({ page }) => {
    const { width, height } = page.viewportSize()!;

    for (const size of [{ width, height }, { width: 360, height: 640 }]) {
      await page.setViewportSize(size);
      await page.goto(`/${language}/${names}`);
      await page.evaluate(() => document.fonts.ready);

      const main = (await page.locator('main').boundingBox())!;
      expect(main).toMatchObject({ x: 0, y: 0, width: size.width });
      const foot = size.height - main.height;
      expect(foot).toBeGreaterThanOrEqual(44);
      expect(foot).toBeLessThan(50);

      // Between the links of the header, the map takes the mouse.
      const hit = await page.evaluate((x) => document.elementFromPoint(x, 30)?.closest('main, header')?.localName, size.width / 2);
      expect(hit).toBe('main');
    }
  });

  test(`the pages in ${language} have titles of their own`, async ({ page }) => {
    const { frame, home, notFound } = texts[language];

    for (const [path, title] of [
      ['', frame.siteTitle],
      [names, `${home.pages.names.title} | ${frame.siteTitle}`],
      ['credits/', `${frame.credits} | ${frame.siteTitle}`],
      ['404.html', `${notFound.title} | ${frame.siteTitle}`],
    ]) {
      await page.goto(`/${language}/${path}`);
      await expect(page).toHaveTitle(title!);
    }
  });

  test(`no page in ${language} scrolls sideways on the narrowest phone`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });

    for (const path of paths) {
      await page.goto(`/${language}/${path}`);
      await page.evaluate(() => document.fonts.ready);
      expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBe(320);
    }
  });

  test(`/${language}/${names} keeps credits and languages on the screen, also beside a panel`, async ({ page }) => {
    await page.goto(`/${language}/${names}`);
    for (const target of alwaysThere(page, language)) await expectInReach(target);

    await openPanel(page);
    for (const target of alwaysThere(page, language)) await expectInReach(target);
    await tabTo(page, link(page, frame.credits));
  });
}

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

test('text is dark on the light background', async ({ page }) => {
  await page.goto('/it/credits/');

  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(245, 245, 247)');
  await expect(page.locator('body')).toHaveCSS('color', 'rgb(29, 29, 31)');
});

test('a language opened in a new tab keeps the part of the address after #', async ({ page, context, browserName }) => {
  test.skip(browserName === 'webkit', "Playwright's WebKit opens no tab for such a click");
  await page.goto(`/it/${names}`);

  const clicks: [string, Parameters<Locator['click']>[0]][] = [
    ['#nom=vda-00014&theme=animal', { modifiers: ['ControlOrMeta'] }],
    ['#nom=vda-00015&theme=animal', { button: 'middle' }],
  ];
  for (const [state, click] of clicks) {
    await page.evaluate((hash) => history.replaceState(null, '', hash), state);
    const opened = context.waitForEvent('page');
    await switchTo(page, 'it', 'fr').click(click);

    await expect(await opened).toHaveURL(`/fr/${names}${state}`);
  }
});

test("the browser's menu on a language gets the part of the address after #", async ({ page }) => {
  await page.goto(`/it/${names}`);
  await page.evaluate(() => history.replaceState(null, '', '#nom=I%C5%93t&theme=animal'));

  // The menu itself is out of a test's reach; its "open in a new tab" takes the address of the link.
  await switchTo(page, 'it', 'fr').hover();
  await page.mouse.down({ button: 'right' });
  await expect(switchTo(page, 'it', 'fr')).toHaveAttribute('href', new RegExp(`/fr/${names}#nom=I%C5%93t&theme=animal$`));
});

test('the blur of the glass keeps the form that older Safari needs', async ({ page }) => {
  await page.goto('/it/');

  const styles = await page.evaluate(async () => {
    const files = [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')];
    const inline = [...document.querySelectorAll('style')].map((style) => style.textContent);
    return [...inline, ...(await Promise.all(files.map(async ({ href }) => (await fetch(href)).text())))].join('');
  });
  expect(styles).toMatch(/-webkit-backdrop-filter:\s*blur\(26px\)/);
  expect(styles).toMatch(/[;{\s]backdrop-filter:\s*blur\(26px\)/);
});
