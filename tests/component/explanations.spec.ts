import { expect, test, type Locator, type Page } from '@playwright/test';
import it from '../../src/texts/it.json' with { type: 'json' };
import {
  cardOf,
  expectNothingTooWide,
  expectRest,
  explanationOf,
  factOf,
  getState,
  groupsOf,
  madeUp,
  mostDisputed,
  openCard,
  serveMadeUp,
} from './card';
import { tabTo } from './keyboard';

const { card: words } = it.names;

const fourOpinions = madeUp.fourOpinions.id;

test.beforeEach(({ page }) => serveMadeUp(page));

const text = (card: Locator, value: string) => card.getByText(value, { exact: true });
const position = (number: number, total: number) =>
  words.position.replace('{number}', String(number)).replace('{total}', String(total));
/** Any "1 of 3", whatever its numbers. */
const anyPosition = new RegExp(`^${words.position.replace(/\{\w+\}/g, '\\d+')}$`);

const nextIn = (part: Locator) => part.getByRole('button', { name: words.next, exact: true });
const previousIn = (part: Locator) => part.getByRole('button', { name: words.previous, exact: true });

/** The parts of a card whose sources disagree: a list that goes by the sentence that says so. */
const partsOf = (page: Page, id: string) =>
  cardOf(page, id).getByRole('list', { name: words.sourcesDisagree }).locator('> li');

/** Checks that a part of the card shows one of its explanations, and none of the others. */
async function expectOnly(part: Locator, id: string, numbers: number[], shown: number) {
  const all = numbers.map((number) => explanationOf(id, 'it', number).text);
  await expect(text(part, all[shown]!)).toBeVisible();
  // Two sources can say the same in the same words.
  for (const other of all.filter((each) => each !== all[shown])) {
    await expect(text(part, other).filter({ visible: true })).toHaveCount(0);
  }
  if (numbers.length > 1) {
    await expect(text(part, position(shown + 1, numbers.length))).toBeVisible();
  } else {
    await expect(part.getByText(anyPosition)).toHaveCount(0);
    await expect(nextIn(part)).toHaveCount(0);
    await expect(previousIn(part)).toHaveCount(0);
  }
}

async function expectParts(page: Page, id: string, shown = groupsOf(id).map(() => 0)) {
  const parts = partsOf(page, id);
  await expect(parts).toHaveCount(shown.length);
  for (const [at, numbers] of groupsOf(id).entries()) await expectOnly(parts.nth(at), id, numbers, shown[at]!);
}

/** Checks where the groups lie, and that nothing has to be scrolled sideways. Columns without room go on below. */
async function expectLayout(page: Page, id: string, layout: 'columns' | 'rows') {
  const card = cardOf(page, id);
  await page.evaluate(() => document.fonts.ready);
  await expectRest(card);
  const boxes = await partsOf(page, id).evaluateAll((parts) =>
    parts.map((part) => {
      const { left, right, top, bottom, width } = part.getBoundingClientRect();
      return { left, right, top, bottom, width };
    }),
  );
  for (const [at, box] of boxes.entries()) {
    // Narrower, and a long word no longer fits.
    expect(box.width).toBeGreaterThanOrEqual(160);
    const before = boxes[at - 1];
    if (!before) continue;
    const isBeside = Math.abs(box.top - before.top) <= 1;
    if (isBeside) expect(box.left).toBeGreaterThanOrEqual(before.right);
    else expect(box.top).toBeGreaterThanOrEqual(before.bottom);
    if (layout === 'rows' || at === 1) expect(isBeside).toBe(layout === 'columns');
  }

  await expectNothingTooWide(card);
}

test('sources that disagree stand side by side', async ({ page }) => {
  await openCard(page, { name: fourOpinions });
  await expect(text(cardOf(page, fourOpinions), words.sourcesDisagree)).toBeVisible();
  await expectParts(page, fourOpinions);
  await expectLayout(page, fourOpinions, 'columns');
});

test('sources that disagree stand below each other on a phone', { tag: '@phone' }, async ({ page }) => {
  await openCard(page, { name: fourOpinions });
  await expectParts(page, fourOpinions);
  await expectLayout(page, fourOpinions, 'rows');
});

test('every explanation of sources that disagree can be reached by keyboard', async ({ page }) => {
  const id = mostDisputed();
  await openCard(page, { name: id });
  await expectParts(page, id);

  const shown = groupsOf(id).map(() => 0);
  for (const [at, numbers] of groupsOf(id).entries()) {
    if (numbers.length === 1) continue;
    await tabTo(page, nextIn(partsOf(page, id).nth(at)));
    while (shown[at]! < numbers.length - 1) {
      await page.keyboard.press('Enter');
      shown[at]!++;
      // The other groups stay as they are.
      await expectParts(page, id, shown);
    }
  }

  const back = shown.findIndex((step) => step > 0);
  await tabTo(page, previousIn(partsOf(page, id).nth(back)));
  await page.keyboard.press('Space');
  shown[back]!--;
  await expectParts(page, id, shown);
});

test('each group shows the facts, the source and the doubt of its own explanation', async ({ page }) => {
  await openCard(page, { name: fourOpinions });
  await expectParts(page, fourOpinions);

  const expectOwn = async (at: number, number: number) => {
    const part = partsOf(page, fourOpinions).nth(at);
    const { source, theme, note } = explanationOf(fourOpinions, 'it', number);
    await expect(factOf(part, it.names.themeLabel)).toHaveText(it.themes[theme].name);
    if (source) await expect(factOf(part, words.source)).toContainText(source);
    else await expect(factOf(part, words.source)).toHaveCount(0);
    for (const [doubt, sentence] of Object.entries(words.notes)) {
      await expect(text(part, sentence)).toHaveCount(doubt === note ? 1 : 0);
    }
  };
  for (const at of [0, 1, 2, 3]) await expectOwn(at, at);

  await nextIn(partsOf(page, fourOpinions).nth(0)).click();
  await expectOwn(0, 4);
  await expectOwn(2, 2);
});

test('the steps stop at the first and at the last explanation, and the keyboard keeps its place', async ({ page }) => {
  const { id } = madeUp.opinionsThatFit;
  const all = [0, 1, 2];
  await openCard(page, { name: id });
  const card = cardOf(page, id);
  await expectOnly(card, id, all, 0);
  await expect(text(card, words.sourcesDisagree)).toHaveCount(0);
  await expect(previousIn(card)).toBeDisabled();
  await expect(nextIn(card)).toBeEnabled();

  await tabTo(page, nextIn(card));
  for (const number of all.slice(1)) {
    await page.keyboard.press('Enter');
    await expectOnly(card, id, all, number);
    await expect(previousIn(card)).toBeEnabled();
    expect((await getState(page)).explanation).toBe(number);
  }
  await expect(nextIn(card)).toBeDisabled();
  await expect(nextIn(card)).toBeFocused();

  await page.keyboard.press('Enter');
  expect((await getState(page)).explanation).toBe(2);
  await previousIn(card).click();
  await expectOnly(card, id, all, 1);
});

test('a step shows the beginning of the next text, also from a button out of sight', { tag: '@phone' }, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 600 });
  await openCard(page, { name: madeUp.oneOpinionLeft.id });
  const card = cardOf(page, madeUp.oneOpinionLeft.id);
  await expectOnly(card, madeUp.oneOpinionLeft.id, [0, 1], 0);
  await expect(text(card, words.sourcesDisagree)).toHaveCount(0);
  await text(card, words.more).click();
  await tabTo(page, nextIn(card));
  await expectRest(card);

  await card.hover();
  await page.mouse.wheel(0, 5000);
  await expect(nextIn(card)).not.toBeInViewport();
  await page.keyboard.press('Enter');

  await expectOnly(card, madeUp.oneOpinionLeft.id, [0, 1], 1);
  await expect(nextIn(card)).toBeInViewport({ ratio: 1 });
  await expect(nextIn(card)).toBeFocused();
  const [start, edge] = [await text(card, explanationOf(madeUp.oneOpinionLeft.id, 'it', 1).text).boundingBox(), await card.boundingBox()];
  expect(start!.y).toBeGreaterThanOrEqual(edge!.y);
  // The details of the first were open, and those of the next are another text.
  await expect(text(card, explanationOf(madeUp.oneOpinionLeft.id, 'it', 1).details)).toBeHidden();
});
