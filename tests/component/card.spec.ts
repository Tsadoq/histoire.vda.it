import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Locator, type Page, type Request } from '@playwright/test';
import { languages } from '../../src/languages';
import en from '../../src/texts/en.json' with { type: 'json' };
import fr from '../../src/texts/fr.json' with { type: 'json' };
import it from '../../src/texts/it.json' with { type: 'json' };
import {
  cardOf,
  expectRest,
  explanationOf,
  factOf,
  fileOf,
  getState,
  longestExplanation,
  madeUp,
  nameOf,
  openCard,
  realPlace,
  serveMadeUp,
  setState,
  slideOf,
  widestNames,
} from './card';
import { tabTo } from './keyboard';
import { canvasOf, expectMap, patience } from './map';

const texts = { it, fr, en };
const { card: words, close, tryAgain, themeLabel, kindLabel, languageLabel } = it.names;

const mountain = madeUp.mountain.id;
const pond = madeUp.pond.id;

test.beforeEach(({ page }) => serveMadeUp(page));

const text = (card: Locator, value: string) => card.getByText(value, { exact: true });
const sourceLinks = (card: Locator) => card.getByRole('link', { name: words.openSource });

for (const language of languages) {
  test(`the card in ${language} shows the explanation and its facts, and the details after "more"`, async ({ page }) => {
    const { names, themes, kinds, languageGroups } = texts[language];
    const { text: short, details, source, links } = explanationOf(mountain, language);
    await openCard(page, { language, name: mountain });
    const card = cardOf(page, mountain);

    await expect(card.getByRole('heading', { level: 2, name: nameOf(mountain) })).toBeVisible();
    await expect(text(card, short)).toBeVisible();
    await expect(factOf(card, names.themeLabel)).toHaveText(themes.landform.name);
    await expect(factOf(card, names.kindLabel)).toHaveText(kinds.mountain.name);
    await expect(factOf(card, names.languageLabel)).toHaveText(languageGroups.french.name);
    await expect(factOf(card, names.card.source)).toContainText(source!);
    await expect(card.getByRole('link', { name: names.card.openSource })).toHaveAttribute('href', links[0]!);

    await expect(text(card, details)).toBeHidden();
    await tabTo(page, text(card, names.card.more));
    await page.keyboard.press('Enter');
    await expect(text(card, details)).toBeVisible();
    await expect(text(card, short)).toBeVisible();
  });

  test(`the card in ${language} shows an explanation of the dataset`, async ({ page }) => {
    const { id, kind } = realPlace;
    await openCard(page, { language, name: id });
    await expect(text(cardOf(page, id), explanationOf(id, language).text)).toBeVisible();
    await expect(factOf(cardOf(page, id), texts[language].names.kindLabel)).toHaveText(texts[language].kinds[kind].name);
  });
}

test('several languages stand in the order of the data', async ({ page }) => {
  const { franco_provencal, latin } = it.languageGroups;
  await openCard(page, { name: pond });
  await expect(factOf(cardOf(page, pond), languageLabel)).toHaveText(
    new RegExp(`^${franco_provencal.name}\\P{L}+${latin.name}$`, 'iu'),
  );
});

const incomplete = [
  { what: 'language and link', id: mountain, explanation: 1, label: languageLabel, links: 0 },
  { what: 'theme', id: madeUp.themeUnknown.id, label: themeLabel, links: 1 },
  { what: 'height', id: madeUp.outsideTheTerrain.id, links: 1 },
  { what: 'name of the source', id: madeUp.sourceWithoutName.id, links: 1 },
];
for (const { what, id, explanation = 0, label, links } of incomplete) {
  test(`a missing ${what} is left out`, async ({ page }) => {
    await openCard(page, { name: id, explanation });
    const card = cardOf(page, id);
    await expect(text(card, explanationOf(id, 'it', explanation).text)).toBeVisible();

    if (label) await expect(card.getByText(label, { exact: true })).toHaveCount(0);
    await expect(sourceLinks(card)).toHaveCount(links);
    await expect(factOf(card, kindLabel)).toBeVisible();
    for (const value of await card.locator('dd').allTextContents()) expect(value.trim()).not.toBe('');
    await expect(card).not.toContainText(/(^|\D)0\s*m\b|undefined|null|unknown/);
  });
}

test('an explanation without further details has no "more"', async ({ page }) => {
  const { id, explanations } = madeUp.nothingMoreToSay;
  await openCard(page, { name: id });

  await expect(text(cardOf(page, id), explanations[0]!.text)).toHaveCount(1);
  await expect(text(cardOf(page, id), words.more)).toHaveCount(0);
});

test('every link of a source can be opened', async ({ page }) => {
  const { id, explanations } = madeUp.stream;
  await openCard(page, { name: id });

  const links = sourceLinks(cardOf(page, id));
  await expect(links).toHaveCount(3);
  expect(await links.evaluateAll((all) => all.map((link) => link.getAttribute('href')))).toEqual(explanations[0]!.links);
  // Someone who hears only the names of the links can tell them apart.
  for (const number of [1, 2, 3]) {
    const link = cardOf(page, id).getByRole('link', { name: `${words.openSource} ${number}`, exact: true });
    await expect(link).toHaveAttribute('target', '_blank');
  }
});

const heights = [
  { of: 'a place that has a point', id: mountain, height: '3.583' },
  { of: 'a place whose position is approximate', id: pond },
  { of: 'a stream', id: madeUp.stream.id },
];
for (const { of, id, height } of heights) {
  test(`the card ${height ? 'shows' : 'leaves out'} the height of ${of}`, async ({ page }) => {
    await openCard(page, { name: id });
    const card = cardOf(page, id);
    await expect(text(card, explanationOf(id, 'it').text)).toBeVisible();

    const [before, after] = it.names.cut.height.split('{height}');
    if (height) await expect(text(card, `${before}${height}${after}`)).toBeVisible();
    else await expect(card).not.toContainText(after!);
  });
}

test('the card says when the explanation is about another name of the place', async ({ page }) => {
  const { id } = madeUp.otherName;
  await openCard(page, { name: id });
  const about = text(cardOf(page, id), words.aboutName.replace('{name}', 'Volto Santo'));
  await expect(about).toBeVisible();

  await setState(page, { name: mountain });
  await expect(text(cardOf(page, mountain), explanationOf(mountain, 'it').text)).toBeVisible();
  await expect(page.getByText(words.aboutName.split('{name}')[0]!)).toHaveCount(0);
});

const doubts = [
  { of: 'an explanation that its source confirms in part', id: pond, note: words.notes.partly_supported },
  { of: 'an explanation whose source was not reached', id: madeUp.sourceNotReached.id, note: words.notes.source_unreachable },
  { of: 'an explanation that is not in doubt', id: mountain },
];
for (const { of, id, note } of doubts) {
  test(`the card ${note ? 'says how far to trust' : 'has no note on'} ${of}`, async ({ page }) => {
    await openCard(page, { name: id });
    const card = cardOf(page, id);
    await expect(text(card, explanationOf(id, 'it').text)).toBeVisible();

    for (const each of Object.values(words.notes)) {
      await expect(text(card, each)).toHaveCount(each === note ? 1 : 0);
    }
    if (note) await expect(text(card, note)).toBeVisible();
  });
}

const failures = [
  { failure: 'is lost on the way', times: 2 },
  { failure: 'is refused by the server', times: 1 },
];
for (const { failure, times } of failures) {
  test(`an explanation that ${failure} comes with the button to try again`, async ({ page }) => {
    let requests = 0;
    let answer!: () => void;
    await page.route(`**/data/${fileOf(mountain, 'it')}`, async (route) => {
      if (++requests > 1) await new Promise<void>((resolve) => (answer = resolve));
      if (requests > times) return route.fallback();
      return failure === 'is lost on the way'
        ? route.abort()
        : route.fulfill({ status: 503, contentType: 'text/html', body: '<p>Service unavailable</p>' });
    });
    await openCard(page, { name: mountain });
    const card = cardOf(page, mountain);

    for (let failed = 1; failed <= times; failed++) {
      await expect(text(card, words.failed)).toBeVisible();
      await expect(card.getByRole('heading', { name: nameOf(mountain) })).toBeVisible();
      await expect(text(card, words.loading)).toHaveCount(0);
      // A screen reader says what changes in there.
      await expect(text(card.locator('[aria-live="polite"], [role="status"]'), words.failed)).toBeVisible();
      await card.getByRole('button', { name: tryAgain, exact: true }).click();
      await expect(text(card, words.loading)).toBeVisible();
      await expect(text(card, words.failed)).toHaveCount(0);
      await expect.poll(() => requests).toBe(failed + 1);
      answer();
    }

    await expect(text(card, explanationOf(mountain, 'it').text)).toBeVisible();
    await expect(text(card, words.failed)).toHaveCount(0);
    expect(requests).toBe(times + 1);
  });
}

test('the other explanation of a name shows with its details closed', async ({ page }) => {
  await openCard(page, { name: mountain });
  const card = cardOf(page, mountain);
  await text(card, words.more).click();
  await expect(text(card, explanationOf(mountain, 'it').details)).toBeVisible();

  await setState(page, { explanation: 1 });
  await expect(text(card, explanationOf(mountain, 'it', 1).text)).toBeVisible();
  await expect(text(card, explanationOf(mountain, 'it', 1).details)).toBeHidden();
  await expect(text(card, explanationOf(mountain, 'it').text)).toHaveCount(0);
});

/** Keeps the explanations of a place from arriving until the returned function is called; that ends when the page has them. */
async function holdExplanations(page: Page, id: string) {
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  const file = `/data/${fileOf(id, 'it')}`;
  // The page may also give the request up, and then long before the release.
  const settled = new Promise<void>((resolve) => {
    const look = (request: Request) => request.url().endsWith(file) && resolve();
    page.on('requestfinished', look);
    page.on('requestfailed', look);
  });
  await page.route(`**${file}`, async (route) => {
    await released;
    await route.fallback();
  });
  return async () => {
    release();
    await settled;
    // Time for the page to read the answer and to draw.
    await page.waitForTimeout(300);
  };
}

test('an explanation that comes late does not replace that of the next name', async ({ page }) => {
  const release = await holdExplanations(page, mountain);
  await openCard(page, { name: mountain });
  await expect(text(cardOf(page, mountain), words.loading)).toBeVisible();

  await setState(page, { name: pond });
  const next = text(cardOf(page, pond), explanationOf(pond, 'it').text);
  await expect(next).toBeVisible();

  await release();
  await expect(next).toBeVisible();
  await expect(page.getByText(explanationOf(mountain, 'it').text, { exact: true })).toHaveCount(0);
});

test('the next name does not stand over the explanation of the one before', async ({ page }) => {
  const release = await holdExplanations(page, pond);
  await openCard(page, { name: mountain });
  const before = page.getByText(explanationOf(mountain, 'it').text, { exact: true });
  await expect(before).toBeVisible();

  await setState(page, { name: pond });
  await expect(text(cardOf(page, pond), words.loading)).toBeVisible();
  await expect(before).toHaveCount(0);

  await release();
  await expect(text(cardOf(page, pond), explanationOf(pond, 'it').text)).toBeVisible();
});

test('the next name shows from its beginning, with its details closed', async ({ page }) => {
  // The name of the second alone is higher than the card in so low a window.
  const [first, next] = [mountain, madeUp.longName.id];
  await page.setViewportSize({ width: 320, height: 400 });
  await openCard(page, { name: first });
  await text(cardOf(page, first), words.more).click();
  await sourceLinks(cardOf(page, first)).scrollIntoViewIfNeeded();
  const headingTop = async (id: string) => {
    const card = (await cardOf(page, id).boundingBox())!;
    const heading = (await cardOf(page, id).getByRole('heading', { name: nameOf(id) }).boundingBox())!;
    return heading.y - card.y;
  };
  expect(await headingTop(first)).toBeLessThan(0);

  await setState(page, { name: next });
  await expect(text(cardOf(page, next), explanationOf(next, 'it').text)).toBeVisible();
  expect(await headingTop(next)).toBeGreaterThanOrEqual(0);
  await expect(text(cardOf(page, next), explanationOf(next, 'it').details)).toBeHidden();
});

test('its button closes the card, and without an open name there is none', async ({ page }) => {
  await openCard(page, { name: mountain });
  await cardOf(page, mountain).getByRole('button', { name: close, exact: true }).click();

  await expect(page.getByRole('main').getByRole('region')).toHaveCount(0);
  expect((await getState(page)).name).toBeUndefined();
});

test('an explanation that never comes counts as lost after twenty seconds', async ({ page }) => {
  await page.clock.install();
  // The clock of the test moves `setTimeout`, but not this.
  await page.addInitScript(() => {
    AbortSignal.timeout = (time) => {
      const limit = new AbortController();
      setTimeout(() => limit.abort(), time);
      return limit.signal;
    };
  });
  let requests = 0;
  await page.route(`**/data/${fileOf(mountain, 'it')}`, () => void requests++);
  await openCard(page, { name: mountain });
  const card = cardOf(page, mountain);

  await expect(text(card, words.loading)).toBeVisible();
  // The twenty seconds count from the request, which starts after the first drawing.
  await expect.poll(() => requests).toBe(1);
  await page.clock.fastForward(20_000);
  await expect(text(card, words.failed)).toBeVisible();
  await expect(card.getByRole('button', { name: tryAgain, exact: true })).toBeVisible();
});

test('after "try again" the focus stays in the card', async ({ page }) => {
  await page.route(`**/data/${fileOf(mountain, 'it')}`, (route) => route.abort(), { times: 1 });
  await openCard(page, { name: mountain });
  const card = cardOf(page, mountain);

  const again = card.getByRole('button', { name: tryAgain, exact: true });
  await expect(again).toBeVisible();
  await tabTo(page, again);
  await page.keyboard.press('Enter');
  await expect(text(card, explanationOf(mountain, 'it').text)).toBeVisible();
  expect(await card.evaluate((card) => card.contains(document.activeElement))).toBe(true);
});

for (const key of ['Enter', 'Escape']) {
  test(`${key} on its button closes the card, and the focus returns to where it was before the first one`, async ({ page }) => {
    // The map could take the focus too.
    await openCard(page, { withMap: true });
    await expectMap(page);
    const before = page.getByRole('banner').getByRole('link').first();
    await before.focus();
    await setState(page, { name: mountain });
    const buttonOf = (id: string) => cardOf(page, id).getByRole('button', { name: close, exact: true });
    await tabTo(page, buttonOf(mountain));
    // From card to card, as by one of the related names.
    await setState(page, { name: pond });
    await expect(buttonOf(pond)).toBeFocused();
    await page.keyboard.press(key);

    await expect(page.getByRole('main').getByRole('region')).toHaveCount(0);
    expect((await getState(page)).name).toBeUndefined();
    await expect(before).toBeFocused();
  });
}

test('the focus goes to the map when nothing had it before the card, or that is gone', async ({ page }) => {
  await openCard(page, { name: mountain, withMap: true });
  await expectMap(page);
  const closeWithKey = async () => {
    await cardOf(page, mountain).getByRole('button', { name: close, exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(cardOf(page, mountain)).toHaveCount(0);
    await expect(canvasOf(page)).toBeFocused();
  };
  await closeWithKey();

  const button = page.getByRole('button', { name: it.names.map.closer, exact: true });
  await button.focus();
  await setState(page, { name: mountain });
  await expect(cardOf(page, mountain)).toBeVisible();
  await button.evaluate((button) => button.remove());
  await closeWithKey();
});

test('a card that never had the focus gives it to nothing when it closes', async ({ page }) => {
  await openCard(page, { withMap: true });
  await expectMap(page);
  const hasNothingFocus = () => page.evaluate(() => document.activeElement === document.body);
  // As after a tap on a search result, whose field lets the focus go.
  await setState(page, { name: mountain });
  await expect(cardOf(page, mountain)).toBeVisible();
  expect(await hasNothingFocus()).toBe(true);

  // As the back button does it.
  await setState(page, { name: undefined });
  await expect(cardOf(page, mountain)).toHaveCount(0);
  // The map would show a thick ring.
  expect(await hasNothingFocus()).toBe(true);
});

test('Escape leaves the card open when it closed something else, and the focus where it is outside the card', async ({
  page,
}) => {
  await openCard(page, {});
  await page.getByRole('banner').getByRole('link').first().focus();
  await setState(page, { name: mountain });
  await expect(cardOf(page, mountain)).toBeVisible();
  const outside = page.getByRole('contentinfo').getByRole('link').first();
  await outside.focus();
  // Listens later than the card, as a list does that opens over it.
  await page.evaluate(() =>
    document.addEventListener('keydown', (event) => event.preventDefault(), { once: true }),
  );

  await page.keyboard.press('Escape');
  await expect(cardOf(page, mountain)).toBeVisible();
  expect((await getState(page)).name).toBe(mountain);

  await page.keyboard.press('Escape');
  await expect(cardOf(page, mountain)).toHaveCount(0);
  await expect(outside).toBeFocused();
});

/** Fails when something lies over the target, or it cannot be scrolled into view. */
const expectInReach = (target: Locator) => target.click({ trial: true, timeout: patience });

test("the longest card leaves the map's buttons and its credit free", async ({ page }) => {
  test.setTimeout(3 * patience);
  const { id, explanation } = longestExplanation('it');
  await openCard(page, { name: id, explanation, withMap: true });
  await expectMap(page);
  const card = cardOf(page, id);
  await text(card, words.more).click();
  await expect(text(card, explanationOf(id, 'it', explanation).details)).toBeVisible();

  const own = page.viewportSize()!;
  // The last three are phones on their side.
  const phones = [
    { width: 360, height: 640 },
    { width: 932, height: 430 },
    { width: 844, height: 390 },
    { width: 640, height: 340 },
  ];
  for (const { width, height } of own.width > 860 ? [own, { width: 1000, height: 480 }] : [own, ...phones]) {
    await test.step(`at ${width}x${height}`, async () => {
      await page.setViewportSize({ width, height });
      await expectRest(card);

      const { closer, farther, wholeValley } = it.names.map;
      for (const name of [closer, farther, wholeValley]) {
        await expectInReach(page.getByRole('button', { name, exact: true }));
      }
      const credit = page.getByRole('link', { name: '© OpenStreetMap', exact: true });
      await expectInReach(credit);

      // A trial would also scroll what a visitor cannot.
      const heading = card.getByRole('heading', { level: 2 });
      await heading.scrollIntoViewIfNeeded();
      await card.hover();
      await page.mouse.wheel(0, 5000);
      const source = sourceLinks(card).last();
      await expect(source).toBeInViewport({ ratio: 1 });
      await expectInReach(source);
      const [below, beside] = [(await source.boundingBox())!, (await credit.boundingBox())!];
      expect(below.y + below.height <= beside.y || below.x >= beside.x + beside.width, 'the credit lies over the card').toBe(true);
      await expectInReach(card.getByRole('button', { name: close, exact: true }));

      const map = (await page.getByRole('main').boundingBox())!;
      const box = (await card.boundingBox())!;
      expect(box.y).toBeGreaterThanOrEqual(map.y);
      expect(box.y + box.height).toBeLessThanOrEqual(map.y + map.height + 1);
      // Beside the map, or on a phone that stands upright along its lower edge.
      if (width > height) expect(box.width).toBeLessThan(map.width / 2);
      else expect(box.width).toBeGreaterThan(map.width * 0.9);
      if (width <= 860) expect(map.y + map.height - box.y - box.height).toBeLessThanOrEqual(16);
    });
  }
});

test('the card needs no scrolling sideways on the narrowest phone', async ({ page }) => {
  test.skip(page.viewportSize()!.width > 860, 'sets a size of phones');
  await page.setViewportSize({ width: 320, height: 568 });
  const { id: longest, explanation } = longestExplanation('it');
  const places = [{ name: madeUp.longName.id }, { name: madeUp.stream.id }, { name: longest, explanation }];
  await openCard(page, places[0]!);
  await page.evaluate(() => document.fonts.ready);

  for (const { name: id, explanation = 0 } of places) {
    await setState(page, { name: id, explanation });
    const card = cardOf(page, id);
    await expect(text(card, explanationOf(id, 'it', explanation).text)).toBeVisible();
    const tooWide = await card.evaluate((card) => {
      const edge = card.getBoundingClientRect().right;
      return [card, ...card.querySelectorAll('*')]
        .filter((element) => element.checkVisibility() && element.clientWidth > 1)
        .filter((element) => element.scrollWidth > element.clientWidth + 1 || element.getBoundingClientRect().right > edge + 1)
        .map((element) => element.outerHTML.slice(0, 80));
    });
    expect(tooWide).toEqual([]);
    expect(await card.evaluate((card) => card.getBoundingClientRect().right)).toBeLessThanOrEqual(320);
  }
});

const narrow = [
  { width: 1024, height: 768 },
  { width: 900, height: 768 },
  { width: 390, height: 844, letters: '150%' },
  { width: 320, height: 568 },
];
for (const { width, height, letters = '100%' } of narrow) {
  test(`no name breaks inside a word at ${width} pixels with letters at ${letters}`, async ({ page }) => {
    test.skip(page.viewportSize()!.width > 860 !== width > 860, 'a size of the other screens');
    await page.setViewportSize({ width, height });
    await openCard(page, { name: mountain });
    await page.addStyleTag({ content: `html { font-size: ${letters} }` });
    await page.evaluate(() => document.fonts.ready);

    for (const id of widestNames()) {
      await setState(page, { name: id });
      const heading = cardOf(page, id).getByRole('heading', { level: 2 });
      const isBroken = await heading.evaluate((heading) => {
        // Then a word that has no room sticks out.
        heading.style.overflowWrap = 'normal';
        heading.style.paddingRight = '0';
        heading.style.marginRight = '34px';
        return heading.scrollWidth > heading.clientWidth;
      });
      expect(isBroken, nameOf(id)).toBe(false);
    }
  });
}

for (const hasFailed of [false, true]) {
  test(`the card ${hasFailed ? 'without its explanation ' : ''}passes the accessibility rules`, async ({ page }) => {
    if (hasFailed) await page.route(`**/data/${fileOf(pond, 'it')}`, (route) => route.abort());
    await openCard(page, { name: pond });
    const card = cardOf(page, pond);
    if (hasFailed) {
      await expect(text(card, words.failed)).toBeVisible();
    } else {
      await text(card, words.more).click();
      await expect(text(card, explanationOf(pond, 'it').details)).toBeVisible();
    }
    // While it slides in, the credit lies over its lower part.
    await expectRest(card);
    // Over a picture axe judges no contrast, and the card lets a little of it through.
    await page.addStyleTag({ content: 'main picture, main canvas { display: none }' });

    await card.evaluate((card) => card.setAttribute('data-checked', ''));

    const { violations, incomplete } = await new AxeBuilder({ page })
      .include('[data-checked]')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'cat.aria', 'cat.name-role-value'])
      .analyze();
    const notJudged = incomplete.filter(({ id }) => id === 'color-contrast');
    expect([...violations, ...notJudged].flatMap(({ id, nodes }) => nodes.map(({ html }) => `${id}: ${html}`))).toEqual([]);
  });
}

test('the card slides in on a phone, but not on paper or for visitors who want less motion', async ({ page }) => {
  test.skip(page.viewportSize()!.width > 860, 'the card slides only on small screens');
  await openCard(page, {});
  expect(await slideOf(page, mountain)).toBeGreaterThan(20);

  await page.emulateMedia({ media: 'print' });
  expect(await slideOf(page, mountain)).toBe(0);

  await page.emulateMedia({ media: 'screen', reducedMotion: 'reduce' });
  expect(await slideOf(page, mountain)).toBe(0);
});
