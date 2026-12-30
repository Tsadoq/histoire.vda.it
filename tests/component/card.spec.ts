import { expect, test, type Locator } from '@playwright/test';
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
} from './card';
import { tabTo } from './keyboard';
import { expectMap, patience } from './map';

const { card: words, close, tryAgain, themeLabel, kindLabel, languageLabel } = it.names;

const mountain = madeUp.mountain.id;
const pond = madeUp.pond.id;
const fourOpinions = madeUp.fourOpinions.id;

test.beforeEach(({ page }) => serveMadeUp(page));

const text = (card: Locator, value: string) => card.getByText(value, { exact: true });
const sourceLinks = (card: Locator) => card.getByRole('link', { name: words.openSource });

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

test('a card that closes gives the focus back to what had it before', async ({ page }) => {
  await openCard(page, {});
  const before = page.getByRole('banner').getByRole('link').first();
  await before.focus();
  await setState(page, { name: mountain });
  const button = cardOf(page, mountain).getByRole('button', { name: close, exact: true });
  await tabTo(page, button);
  // From card to card, as by one of the related names.
  await setState(page, { name: pond });
  await expect(cardOf(page, pond).getByRole('button', { name: close, exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main').getByRole('region')).toHaveCount(0);
  await expect(before).toBeFocused();
});

test("the longest card leaves the map's buttons and its credit free", { tag: '@phone' }, async ({ page }) => {
  test.setTimeout(3 * patience);
  const { id, explanation } = longestExplanation('it');
  await openCard(page, { name: id, explanation, withMap: true });
  await expectMap(page);
  const card = cardOf(page, id);
  await text(card, words.more).click();
  await expect(text(card, explanationOf(id, 'it', explanation).details)).toBeVisible();

  // Upright, and on its side.
  for (const [width, height] of [[390, 844], [844, 390]] as const) {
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
      // Beside the map, or along its lower edge.
      if (width > height) expect(box.width).toBeLessThan(map.width / 2);
      else expect(box.width).toBeGreaterThan(map.width * 0.9);
      expect(map.y + map.height - box.y - box.height).toBeLessThanOrEqual(16);
    });
  }
});

test('the card needs no scrolling sideways on the narrowest phone', { tag: '@phone' }, async ({ page }) => {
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
