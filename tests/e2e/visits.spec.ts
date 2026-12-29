import { test, type Locator, type Page } from '@playwright/test';
import type { Language } from '../../src/languages';
import { tabTo } from '../component/keyboard';
import { expect, expectMap, patience } from '../component/map';
import { openName, texts } from '../component/name-list';
import { cardNamed, servedExplanations, servedNames } from './site';

test.describe.configure({ timeout: 6 * patience });
test.use({
  locale: 'fr-FR',
  actionTimeout: patience,
  hasTouch: async ({ viewport }, use) => use(viewport!.width <= 860),
});

/** What the console of the page has said of errors, in all the pages of the visit. */
let errors: string[];

test.beforeEach(({ page }) => {
  errors = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`${message.text()} (${message.location().url})`);
  });
  page.on('pageerror', (error) => errors.push(String(error)));
});

const { home, names: words } = texts.fr;
const path = 'noms-et-origines/';

const press = (target: Locator) => (test.info().project.use.viewport!.width <= 860 ? target.tap() : target.click());

/** Checks that the visit has ended with the card of a name, in the right language and without an error on the way. */
async function expectEnd(page: Page, language: Language, id: string) {
  const names = await servedNames(page);
  const row = names.id.indexOf(id);
  const [explanation] = (await servedExplanations(page, id, language))[id]!;
  const { kindLabel } = texts[language].names;

  await expect(page).toHaveURL(new RegExp(`/${language}/${path}#nom=${id}\\b`));
  await expect(page.locator('html')).toHaveAttribute('lang', language);
  const card = cardNamed(page, names.name[row]!);
  await expect(card.getByText(explanation!.text, { exact: true })).toBeVisible();
  await expect(card.getByText(kindLabel, { exact: true }).first()).toBeAttached();
  await expect(card).toContainText(texts[language].kinds[names.words.kind[names.kind[row]!]!].name);
  expect(errors).toEqual([]);
  return card;
}

/** Whether the visitor sees the title of a page of the home page. */
const isSeen = (page: Page, title: string) =>
  page
    .getByRole('main')
    .getByRole('heading', { name: title, exact: true, includeHidden: true })
    .evaluate((heading) => {
      const { top, bottom } = heading.getBoundingClientRect();
      let opacity = heading.checkVisibility({ visibilityProperty: true }) ? 1 : 0;
      for (let at: Element | null = heading; at; at = at.parentElement) opacity *= Number(getComputedStyle(at).opacity);
      return opacity > 0.9 && top >= 0 && bottom <= innerHeight;
    });

const openMap = (page: Page) => page.getByRole('main').getByRole('link', { name: home.pages.names.button, exact: true });

/** The first of the names written on the map that nothing covers, with its middle. */
const writtenName = (page: Page) =>
  page.evaluate(() => {
    for (const label of document.querySelectorAll('.map-labels > *')) {
      const { left, top, width, height } = label.getBoundingClientRect();
      const [x, y] = [left + width / 2, top + height / 2];
      if (document.elementFromPoint(x, y)?.matches('canvas.map')) return { name: label.textContent!, x, y };
    }
    return undefined;
  });

test('a visitor with a French browser scrolls through the home page and finds a name on the map', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL('/fr/');

  for (const { title } of Object.values(home.pages)) {
    await expect(async () => {
      if (await isSeen(page, title)) return;
      await page.mouse.wheel(0, 150);
      throw new Error(`"${title}" does not come.`);
    }).toPass({ timeout: patience, intervals: [50] });
  }
  await page.mouse.wheel(0, 100_000);
  await expect(page.getByText(home.upcoming.fair, { exact: true })).toBeInViewport();
  await page.mouse.wheel(0, -100_000);
  await expect.poll(() => isSeen(page, home.pages.names.title)).toBe(true);
  await press(openMap(page));

  await page.waitForURL(`**/fr/${path}`);
  await expectMap(page);
  let written: Awaited<ReturnType<typeof writtenName>>;
  await expect(async () => {
    const before = written;
    written = await writtenName(page);
    expect(written).toBeDefined();
    expect(written, 'the names stand still').toEqual(before);
  }).toPass({ timeout: patience, intervals: [300] });
  const { name, x, y } = written!;
  if (page.viewportSize()!.width <= 860) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);

  await expect(cardNamed(page, name)).toBeVisible();
  await expectEnd(page, 'fr', openName(page)!);
});

test('a visitor with only a keyboard goes through the home page and finds a name in the list', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL('/fr/');

  const main = page.getByRole('main');
  const [first, ...others] = Object.values(home.pages);
  const stops = [
    { title: first!.title, control: openMap(page) },
    ...others.map(({ title, button }) => ({ title, control: main.getByRole('button', { name: `${title} ${button}` }) })),
  ];
  const stopAt = async ({ title, control }: (typeof stops)[number], backwards = false) => {
    await tabTo(page, control, backwards);
    // Also before the next key: nobody presses two within one picture of the screen.
    await expect.poll(() => isSeen(page, title), title).toBe(true);
  };
  for (const stop of stops) await stopAt(stop);
  for (const stop of stops.slice(0, -1).reverse()) await stopAt(stop, true);
  await page.keyboard.press('Enter');

  await page.waitForURL(`**/fr/${path}`);
  await expectMap(page);
  const { list, card: cardWords } = words;
  await tabTo(page, main.getByRole('button', { name: list.open, exact: true }));
  await page.keyboard.press('Space');
  const panel = page.getByRole('dialog', { name: list.title, exact: true });
  await expect(panel).toBeVisible();

  const letters = panel.getByRole('group', { name: list.letters, exact: true }).getByRole('button', { disabled: false });
  await tabTo(page, letters.nth(Math.floor((await letters.count()) / 2)));
  const letter = await page.locator(':focus').innerText();
  await page.keyboard.press('Enter');
  const row = panel.getByRole('listitem').locator(':focus');
  await expect(row).toHaveCount(1);
  const name = await row.locator('span').innerText();
  expect(name.normalize('NFD')[0]!.toUpperCase()).toBe(letter);
  await page.keyboard.press('Enter');

  await expect(cardNamed(page, name)).toBeVisible();
  const card = await expectEnd(page, 'fr', openName(page)!);
  const view = card.getByRole('button', { name: cardWords.views.related, exact: true });
  await tabTo(page, view);
  await expect(view).toBeInViewport({ ratio: 1 });
});

test('a visitor switches a shared link to another language and keeps its name and its filter', async ({ page }) => {
  const { id, themes, words } = await servedNames(page);
  const row = themes.findIndex((own) => own.length > 0);
  const theme = words.themes[themes[row]![0]!]!;
  // The browser asks for French, but the link names a language.
  await page.goto(`/it/${path}#nom=${id[row]}&theme=${theme}`);
  await expectEnd(page, 'it', id[row]!);

  await press(
    page
      .getByRole('navigation', { name: texts.it.frame.languageSwitch, exact: true })
      .getByRole('link', { name: texts.en.frame.languageName, exact: true }),
  );
  await expect(page).toHaveURL(`/en/${path}#nom=${id[row]}&theme=${theme}`);
  await expectEnd(page, 'en', id[row]!);
  const chosen = page.getByRole('main').getByRole('button', { name: new RegExp(`^${texts.en.themes[theme].name}`), pressed: true });
  await expect(chosen.first()).toBeAttached();
});
