import { expect, test, type Locator, type Page, type Request } from '@playwright/test';
import it from '../../src/texts/it.json' with { type: 'json' };
import {
  cardOf,
  expectAccessible,
  expectInReach,
  expectNothingTooWide,
  expectRest,
  explanationOf,
  factOf,
  fileOf,
  longestExplanation,
  madeUp,
  nameOf,
  openCard,
  serveMadeUp,
  setState,
  slideOf,
  widestNames,
} from './card';
import { tabTo } from './keyboard';
import { canvasOf, expectMap, patience } from './map';

const { card: words, close, tryAgain, themeLabel, kindLabel, languageLabel } = it.names;

const mountain = madeUp.mountain.id;
const pond = madeUp.pond.id;
const fourOpinions = madeUp.fourOpinions.id;

test.beforeEach(({ page }) => serveMadeUp(page));

const text = (card: Locator, value: string) => card.getByText(value, { exact: true });
const sourceLinks = (card: Locator) => card.getByRole('link', { name: words.openSource });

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
    // A browser may say nothing more of a request that the page has given up.
    await Promise.race([settled, page.waitForTimeout(2000)]);
    // Time for the page to read the answer and to draw.
    await page.waitForTimeout(300);
  };
}

test.describe('at every width the same', () => {
  test.skip(({ viewport }) => viewport!.width <= 860, 'tried on a wide screen');

  test('the card shows the explanation and its facts, and the details after "more"', async ({ page }) => {
    const { text: short, details, source, links } = explanationOf(mountain, 'it');
    const { franco_provencal, latin } = it.languageGroups;
    await openCard(page, { name: mountain });
    const card = cardOf(page, mountain);

    await expect(card.getByRole('heading', { level: 2, name: nameOf(mountain) })).toBeVisible();
    await expect(text(card, short)).toBeVisible();
    await expect(factOf(card, themeLabel)).toHaveText(it.themes.landform.name);
    await expect(factOf(card, kindLabel)).toHaveText(it.kinds.mountain.name);
    // In the order of the data.
    await expect(factOf(card, languageLabel)).toHaveText(
      new RegExp(`^${franco_provencal.name}\\P{L}+${latin.name}$`, 'iu'),
    );
    await expect(factOf(card, words.source)).toContainText(source!);
    await expect(sourceLinks(card)).toHaveAttribute('href', links[0]!);

    await expect(text(card, details)).toBeHidden();
    await tabTo(page, text(card, words.more));
    await page.keyboard.press('Enter');
    await expect(text(card, details)).toBeVisible();
    await expect(text(card, short)).toBeVisible();
  });

  test('what an explanation lacks is left out', async ({ page }) => {
    await openCard(page, {});
    for (const { what, id, explanation = 0, label, links = 1 } of [
      { what: 'language and link', id: mountain, explanation: 1, label: languageLabel, links: 0 },
      { what: 'theme', id: madeUp.themeUnknown.id, label: themeLabel },
      { what: 'height', id: madeUp.outsideTheTerrain.id },
      { what: 'name of the source', id: madeUp.sourceWithoutName.id },
      { what: 'further details', id: madeUp.nothingMoreToSay.id, label: words.more },
    ]) {
      await test.step(what, async () => {
        await setState(page, { name: id, explanation });
        const card = cardOf(page, id);
        await expect(text(card, explanationOf(id, 'it', explanation).text)).toBeVisible();

        if (label) await expect(text(card, label)).toHaveCount(0);
        await expect(sourceLinks(card)).toHaveCount(links);
        await expect(factOf(card, kindLabel)).toBeVisible();
        for (const value of await card.locator('dd').allTextContents()) expect(value.trim()).not.toBe('');
        await expect(card).not.toContainText(/(^|\D)0\s*m\b|undefined|null|unknown/);
      });
    }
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

  test('the card shows the height of a place, but of an approximate one only beside the cut, and never of a stream', async ({ page }) => {
    await openCard(page, {});
    const [before, after] = it.names.cut.height.split('{height}');
    const stream = madeUp.stream.id;
    for (const { id, view, height } of [
      { id: mountain, view: 'explanation', height: '3.583' },
      { id: pond, view: 'explanation' },
      { id: pond, view: 'cut', height: '700' },
      { id: stream, view: 'explanation' },
      { id: stream, view: 'cut' },
      { id: madeUp.outsideTheTerrain.id, view: 'cut' },
    ] as const) {
      await test.step(`${nameOf(id)}, ${view}`, async () => {
        await setState(page, { name: id, view });
        const card = cardOf(page, id);
        await expect(card).toHaveAttribute('data-view', view);
        if (height) await expect(text(card, `${before}${height}${after}`)).toBeVisible();
        else await expect(card).not.toContainText(after!);
      });
    }
  });

  test('the card says how far to trust an explanation, and when it is about another name of the place', async ({ page }) => {
    const { partly_supported, source_unreachable } = words.notes;
    const aboutName = words.aboutName.replace('{name}', 'Volto Santo');
    await openCard(page, {});
    for (const { id, note } of [
      { id: pond, note: partly_supported },
      { id: madeUp.sourceNotReached.id, note: source_unreachable },
      { id: madeUp.otherName.id, note: aboutName },
      { id: mountain },
    ]) {
      await test.step(note ?? 'nothing to say', async () => {
        await setState(page, { name: id });
        const card = cardOf(page, id);
        await expect(text(card, explanationOf(id, 'it').text)).toBeVisible();
        for (const each of [partly_supported, source_unreachable, aboutName]) {
          await expect(text(card, each)).toHaveCount(each === note ? 1 : 0);
        }
      });
    }
  });

  test('an explanation that is lost on the way comes with the button to try again', async ({ page }) => {
    let requests = 0;
    let answer!: () => void;
    await page.route(`**/data/${fileOf(mountain, 'it')}`, async (route) => {
      if (++requests > 1) await new Promise<void>((resolve) => (answer = resolve));
      return requests > 2 ? route.fallback() : route.abort();
    });
    await openCard(page, { name: mountain });
    const card = cardOf(page, mountain);

    for (const failed of [1, 2]) {
      await expect(text(card, words.failed)).toBeVisible();
      await expect(card.getByRole('heading', { name: nameOf(mountain) })).toBeVisible();
      await expect(text(card, words.loading)).toHaveCount(0);
      // A screen reader says what changes in there.
      await expect(text(card.locator('[aria-live="polite"], [role="status"]'), words.failed)).toBeVisible();
      await tabTo(page, card.getByRole('button', { name: tryAgain, exact: true }));
      await page.keyboard.press('Enter');
      await expect(text(card, words.loading)).toBeVisible();
      await expect(text(card, words.failed)).toHaveCount(0);
      await expect.poll(() => requests).toBe(failed + 1);
      answer();
    }

    await expect(text(card, explanationOf(mountain, 'it').text)).toBeVisible();
    await expect(text(card, words.failed)).toHaveCount(0);
    expect(requests).toBe(3);
    // The button that had the focus is gone.
    expect(await card.evaluate((card) => card.contains(document.activeElement))).toBe(true);
  });

  test('each name shows its own explanation alone, also when one comes late', async ({ page }) => {
    const [first, late, next] = [pond, mountain, madeUp.longName.id];
    const textOf = (id: string) => page.getByText(explanationOf(id, 'it').text, { exact: true });
    const release = await holdExplanations(page, late);
    await openCard(page, { name: first });
    await expect(textOf(first)).toBeVisible();

    await setState(page, { name: late });
    await expect(text(cardOf(page, late), words.loading)).toBeVisible();
    await expect(textOf(first)).toHaveCount(0);

    await setState(page, { name: next });
    await expect(textOf(next)).toBeVisible();
    await release();
    await expect(textOf(next)).toBeVisible();
    await expect(textOf(late)).toHaveCount(0);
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

  test('a card that closes gives back the focus, if it had it', async ({ page }) => {
    // The map could take the focus too.
    await openCard(page, { withMap: true });
    await expectMap(page);
    const closeOf = (id: string) => cardOf(page, id).getByRole('button', { name: close, exact: true });
    const expectClosed = () => expect(page.getByRole('main').getByRole('region')).toHaveCount(0);
    const open = async (id: string) => {
      await setState(page, { name: id });
      await expect(cardOf(page, id)).toBeVisible();
    };

    await test.step('to nothing, as after a tap on a search result and the back button', async () => {
      await open(mountain);
      await setState(page, { name: undefined });
      await expectClosed();
      // The map would show a thick ring.
      await expect(page.locator('body')).toBeFocused();
    });

    await test.step('to the map, when nothing had it before', async () => {
      await open(mountain);
      await closeOf(mountain).press('Enter');
      await expectClosed();
      await expect(canvasOf(page)).toBeFocused();
    });

    const before = page.getByRole('banner').getByRole('link').first();
    await test.step('to what had it before the first of several cards', async () => {
      await before.focus();
      await open(mountain);
      await tabTo(page, closeOf(mountain));
      // From card to card, as by one of the related names.
      await open(pond);
      await expect(closeOf(pond)).toBeFocused();
      await page.keyboard.press('Enter');
      await expectClosed();
      await expect(before).toBeFocused();
    });

    await test.step('to the map, when that is gone', async () => {
      const button = page.getByRole('button', { name: it.names.map.closer, exact: true });
      await button.focus();
      await open(mountain);
      await button.evaluate((button) => button.remove());
      await closeOf(mountain).press('Enter');
      await expectClosed();
      await expect(canvasOf(page)).toBeFocused();
    });

    await test.step('to nothing, when it is outside the card', async () => {
      const outside = page.getByRole('contentinfo').getByRole('link').first();
      await before.focus();
      await open(mountain);
      await outside.focus();
      await page.keyboard.press('Escape');
      await expectClosed();
      await expect(outside).toBeFocused();
    });
  });

  test('Escape leaves the card open when it closed something else', async ({ page }) => {
    await openCard(page, { name: mountain });
    await expect(cardOf(page, mountain)).toBeVisible();
    // Listens later than the card, as a list does that opens over it.
    await page.evaluate(() =>
      document.addEventListener('keydown', (event) => event.preventDefault(), { once: true }),
    );
    await page.keyboard.press('Escape');
    await expect(cardOf(page, mountain)).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(cardOf(page, mountain)).toHaveCount(0);
  });
});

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
    await expectNothingTooWide(card);
  }
});

for (const [width, height] of [[900, 768], [320, 568]] as const) {
  test(`no name breaks inside a word at ${width} pixels`, async ({ page }) => {
    test.skip(page.viewportSize()!.width > 860 !== width > 860, 'a size of the other screens');
    await page.setViewportSize({ width, height });
    await openCard(page, { name: mountain });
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

test('the card passes the accessibility rules, also without its explanation or with sources that disagree', async ({ page }) => {
  const lost = madeUp.outsideTheTerrain.id;
  await page.route(`**/data/${fileOf(lost, 'it')}`, (route) => route.abort());
  await openCard(page, { name: pond });
  await text(cardOf(page, pond), words.more).click();
  await expect(text(cardOf(page, pond), explanationOf(pond, 'it').details)).toBeVisible();
  await expectAccessible(cardOf(page, pond));

  await setState(page, { name: lost });
  await expect(text(cardOf(page, lost), words.failed)).toBeVisible();
  await expectAccessible(cardOf(page, lost));

  await setState(page, { name: fourOpinions });
  await expect(cardOf(page, fourOpinions).getByRole('list', { name: words.sourcesDisagree })).toBeVisible();
  await expectAccessible(cardOf(page, fourOpinions));
});

test('the card slides in on a phone, but not on paper or for visitors who want less motion', async ({ page }) => {
  test.skip(page.viewportSize()!.width > 860, 'the card slides only on small screens');
  await openCard(page, {});
  expect(await slideOf(page, mountain)).toBeGreaterThan(20);

  await page.emulateMedia({ media: 'print' });
  expect(await slideOf(page, mountain)).toBe(0);

  await page.emulateMedia({ media: 'screen', reducedMotion: 'reduce' });
  expect(await slideOf(page, mountain)).toBe(0);
});
