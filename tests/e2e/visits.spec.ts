import { test, type Page } from '@playwright/test';
import type { Language } from '../../src/languages';
import { tabTo } from '../component/keyboard';
import { expect, expectMap, patience } from '../component/map';
import { openName, texts } from '../component/name-list';
import { expectNoFault } from './axe';
import { cardNamed, servedExplanations, servedNames, servedPlace } from './site';

test.describe.configure({ timeout: 6 * patience });
test.use({ locale: 'fr-FR', actionTimeout: patience });

/** What the console of the page has said of errors, in all the pages of the visit. */
let errors: string[];

// On the context, which also hears the pages that a visit opens in a new tab.
test.beforeEach(({ context }) => {
  errors = [];
  context.on('console', (message) => {
    if (message.type() === 'error') errors.push(`${message.text()} (${message.location().url})`);
  });
  context.on('weberror', (error) => errors.push(String(error.error())));
});

const { home, names: words } = texts.fr;
const path = 'noms-et-origines/';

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

/** The link of a scene of the home page; two of them have the same words. */
const linkOf = (page: Page, { title, button }: { title: string; button: string }) =>
  page.locator('.scene').filter({ hasText: title }).getByRole('link', { name: button, exact: true });

const openMap = (page: Page) => linkOf(page, home.pages.names);

/** The scenes of the home page in their order, each with its control. */
const stopsOf = (page: Page) =>
  Object.values(home.pages).map((scene) => {
    const { title, button } = scene;
    const isBuilt = [home.pages.names, home.pages.time, home.pages.seaOfClouds].includes(scene);
    const control = isBuilt ? linkOf(page, scene) : page.getByRole('main').getByRole('button', { name: `${title} ${button}` });
    return { title, control };
  });

async function stopAt(page: Page, { title, control }: ReturnType<typeof stopsOf>[number], backwards = false) {
  await tabTo(page, control, backwards);
  // Also before the next key: nobody presses two within one picture of the screen.
  await expect.poll(() => isSeen(page, title), title).toBe(true);
}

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

test.describe('with a finger', { tag: '@phone' }, () => {
  test.use({ hasTouch: true });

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
    await openMap(page).tap();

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
    await page.touchscreen.tap(x, y);

    await expect(cardNamed(page, name)).toBeVisible();
    await expectEnd(page, 'fr', openName(page)!);
  });
});

test('a visitor with only a keyboard goes through the home page and finds a name in the list', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL('/fr/');

  const main = page.getByRole('main');
  const stops = stopsOf(page);
  for (const stop of stops) await stopAt(page, stop);
  for (const stop of stops.slice(0, -1).reverse()) await stopAt(page, stop, true);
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

test('a visitor with only a keyboard goes from the home page to the card of a peak whose note they read', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL('/fr/');

  const main = page.getByRole('main');
  const { time } = home.pages;
  await tabTo(page, linkOf(page, time));
  await expect.poll(() => isSeen(page, time.title)).toBe(true);
  await page.keyboard.press('Enter');
  await page.waitForURL('**/fr/heure-sur-les-montagnes/');

  const { hours } = texts.fr;
  const [peak] = (await servedPlace(page, 'pallusieux')).hourPeaks;
  const peakButton = main.getByRole('group', { name: hours.hourPeaks.label, exact: true }).getByRole('button', { name: peak!.name });
  const june = main.getByRole('button', { name: hours.days.june, exact: true });
  const note = page.locator('.hours .note section');
  // The program of the page has started once its first place is there.
  await expect(june).toBeVisible();
  // The first of these keys ends the flight.
  await tabTo(page, main.getByRole('combobox', { name: hours.places.label, exact: true }));
  // For a moment after its end a shield lies over the page, under which axe judges no contrast.
  await expect(page.locator('#start, canvas.flight, .shield')).toHaveCount(0);
  // The first letter of an option chooses it.
  await page.keyboard.press('p');
  await expect(page).toHaveURL(/#lieu=pallusieux$/);
  await expect(peakButton).toBeVisible();

  await tabTo(page, june);
  await page.keyboard.press('Enter');
  await expect(june).toHaveAttribute('aria-pressed', 'true');
  await expect(note).toHaveCount(0);
  // Also that axe has judged every text. The choice of the place has an arrow behind it, which axe cannot judge.
  const expectAllJudged = async (where: string) => {
    const unjudged = await expectNoFault(page, where);
    expect.soft(unjudged.filter((html) => !html.startsWith('<select ')), `${where}: not judged`).toEqual([]);
  };
  await expectAllJudged('the page of the hours');

  await tabTo(page, peakButton, true);
  await page.keyboard.press('Enter');
  await expect(note.getByRole('heading', { name: peak!.name, exact: true })).toBeVisible();
  await expectAllJudged('the open note');

  // The note lies before the panel.
  await tabTo(page, note.getByRole('link', { name: hours.note.card, exact: true }), true);
  const [namesPage] = await Promise.all([page.waitForEvent('popup'), page.keyboard.press('Enter')]);
  await expectEnd(namesPage, 'fr', peak!.id);
});

test('a visitor with only a keyboard goes from the home page over the clouds to the card of a place above them', async ({ page }) => {
  // The clouds then stand still, or a computer without a graphics card would draw them all the time.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page).toHaveURL('/fr/');

  const main = page.getByRole('main');
  // Scene by scene down to that of the clouds.
  const stops = stopsOf(page);
  for (const stop of stops) {
    await stopAt(page, stop);
    if (stop.title === home.pages.seaOfClouds.title) break;
  }
  await page.keyboard.press('Enter');
  await page.waitForURL('**/fr/mer-de-nuages/');

  const { clouds } = texts.fr;
  await expectMap(page);
  const slider = main.getByRole('slider', { name: clouds.cloudTop.label, exact: true });
  await tabTo(page, slider);
  await page.keyboard.press('ArrowRight');
  await expect(slider).toHaveValue('1510');
  await expect(page).toHaveURL(/#1510$/);
  const written = main.locator('.map-labels').getByRole('button');
  await expect(written.first()).toBeVisible();
  // Also that axe has judged every text.
  const expectAllJudged = async (where: string) => expect.soft(await expectNoFault(page, where), `${where}: not judged`).toEqual([]);
  await expectAllJudged('the page of the sea of clouds');

  await tabTo(page, written.first());
  const name = await page.locator(':focus').innerText();
  await page.keyboard.press('Enter');
  const note = main.getByRole('region', { name, exact: true });
  await expect(note).toBeFocused();
  await expectAllJudged('the open note');

  // The panel lies before the note.
  const explain = main.getByRole('button', { name: clouds.explanation.button, exact: true });
  await tabTo(page, explain, true);
  await page.keyboard.press('Enter');
  const explanation = main.getByText(clouds.explanation.text, { exact: true });
  await expect(explanation).toBeVisible();
  await expectAllJudged('the open explanation');

  await tabTo(page, note.getByRole('link', { name: clouds.note.card, exact: true }));
  const [namesPage] = await Promise.all([page.waitForEvent('popup'), page.keyboard.press('Enter')]);
  await expect(cardNamed(namesPage, name)).toBeVisible();
  await expectEnd(namesPage, 'fr', openName(namesPage)!);
});

test('a visitor switches a shared link to another language and keeps its name and its filter', async ({ page }) => {
  const { id, themes, words } = await servedNames(page);
  const row = themes.findIndex((own) => own.length > 0);
  const theme = words.themes[themes[row]![0]!]!;
  // The browser asks for French, but the link names a language.
  await page.goto(`/it/${path}#nom=${id[row]}&theme=${theme}`);
  await expectEnd(page, 'it', id[row]!);

  await page
    .getByRole('navigation', { name: texts.it.frame.languageSwitch, exact: true })
    .getByRole('link', { name: texts.en.frame.languageName, exact: true })
    .click();
  await expect(page).toHaveURL(`/en/${path}#nom=${id[row]}&theme=${theme}`);
  await expectEnd(page, 'en', id[row]!);
  const chosen = page.getByRole('main').getByRole('button', { name: new RegExp(`^${texts.en.themes[theme].name}`), pressed: true });
  await expect(chosen.first()).toBeAttached();
});
