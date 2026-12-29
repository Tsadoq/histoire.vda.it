import { expect, test, type Locator, type Page } from '@playwright/test';
import { languages } from '../../src/languages';
import en from '../../src/texts/en.json' with { type: 'json' };
import fr from '../../src/texts/fr.json' with { type: 'json' };
import it from '../../src/texts/it.json' with { type: 'json' };
import {
  cardOf,
  expectAccessible,
  expectInReach,
  expectNothingTooWide,
  expectRest,
  explanationOf,
  explanationsOf,
  factOf,
  getState,
  groupsOf,
  madeUp,
  mostAgreed,
  mostDisputed,
  openCard,
  serveMadeUp,
  setState,
} from './card';
import { tabTo } from './keyboard';
import { expectMap, patience, pixelsOf } from './map';

const texts = { it, fr, en };
const { card: words, close, map: mapWords } = it.names;

const fourOpinions = madeUp.fourOpinions.id;
const twoOpinions = madeUp.twoOpinions.id;

const agreed = mostAgreed();

test.beforeEach(({ page }) => serveMadeUp(page));

const text = (card: Locator, value: string) => card.getByText(value, { exact: true });
const position = (number: number, total: number, { position } = words) =>
  position.replace('{number}', String(number)).replace('{total}', String(total));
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

test('groups of sources that disagree stand side by side, or below each other on a phone', async ({ page }) => {
  const { groups: id } = mostDisputed();
  await openCard(page, { name: id });
  await expect(text(cardOf(page, id), words.sourcesDisagree)).toBeVisible();
  await expectParts(page, id);
  await expectLayout(page, id, page.viewportSize()!.width > 860 ? 'columns' : 'rows');
});

for (const { width, layout } of [
  { width: 861, layout: 'columns' },
  { width: 860, layout: 'rows' },
  { width: 320, layout: 'rows' },
] as const) {
  test(`four groups stand in ${layout} at a width of ${width}`, async ({ page }) => {
    test.skip(page.viewportSize()!.width > 860 !== width > 800, 'one size of each browser is enough');
    await page.setViewportSize({ width, height: 800 });
    await openCard(page, { name: fourOpinions });
    await expectParts(page, fourOpinions);
    await expectLayout(page, fourOpinions, layout);
  });
}

const wideSizes = [
  [861, 480], [861, 501], [861, 560], [948, 501], [1024, 501], [1100, 501],
  [1280, 480], [1280, 501], [1280, 561], [1000, 800], [1440, 900], [1920, 1080],
] as const;

/** What lies at the left of a wide card and under it, and what of its first row of groups is in sight. */
const measure = (card: Locator) =>
  card.evaluate((card) => {
    const boxOf = (element: Element) => element.getBoundingClientRect();
    const { left, right, top, bottom, width } = boxOf(card);
    const covered = ['.filter-row', '.filter-line', '.sentence', '.list-panel'].filter((selector) =>
      [...document.querySelectorAll(selector)]
        .filter((other) => other.checkVisibility({ visibilityProperty: true, opacityProperty: true }))
        .map(boxOf)
        .some((other) => other.left < right && other.right > left && other.top < bottom && other.bottom > top),
    );
    const groups = [...card.querySelectorAll('.card-groups > li')];
    const firstRow = groups.filter((group) => Math.abs(boxOf(group).top - boxOf(groups[0]!).top) < 1);
    const starts = firstRow.map((group) => boxOf(group.querySelector('.card-text')!).top);
    return {
      covered,
      inFirstRow: firstRow.length,
      narrowest: Math.min(...groups.map((group) => boxOf(group).width)),
      unlevel: Math.max(...starts) - Math.min(...starts),
      textInSight: bottom - Math.max(...starts),
      rem: width / parseFloat(getComputedStyle(document.documentElement).fontSize),
    };
  });

for (const form of ['buttons', 'sentence']) {
  for (const withList of [false, true]) {
    const what = `the filter as ${form}${withList ? ' and the open list' : ''}`;
    test(`a wide card shows its texts and leaves ${what} free`, async ({ page }) => {
      test.skip(page.viewportSize()!.width <= 860, 'the card comes from below');
      await page.addInitScript((form) => localStorage.setItem('filter-form', form), form);
      await openCard(page, { name: fourOpinions });
      await expectParts(page, fourOpinions);
      await page.evaluate(() => document.fonts.ready);
      const card = cardOf(page, fourOpinions);
      await card.locator('details').evaluateAll((all: HTMLDetailsElement[]) => all.forEach((each) => (each.open = true)));
      // The longest thing that it says.
      const status = page.locator(form === 'sentence' ? '.sentence' : '.filter-line').getByRole('status');
      await status.evaluate((status, noMatch) => (status.textContent = noMatch), it.names.filter.noMatch);
      if (withList) {
        await page.getByRole('button', { name: it.names.list.open, exact: true }).click();
        await expect(page.getByRole('dialog', { name: it.names.list.title, exact: true })).toBeVisible();
      }

      for (const [width, height] of wideSizes) {
        await test.step(`at ${width}x${height}`, async () => {
          await page.setViewportSize({ width, height });
          const { covered, narrowest, unlevel, textInSight, rem } = await measure(card);
          expect(covered).toEqual([]);
          expect(narrowest).toBeGreaterThanOrEqual(160);
          expect(unlevel).toBeLessThanOrEqual(1);
          expect(textInSight).toBeGreaterThanOrEqual(64);
          expect(rem).toBeLessThanOrEqual(76);
        });
      }
    });
  }
}

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`a card with groups is wide in the explanation alone, also after the old word (${reducedMotion})`, async ({ page }) => {
    test.skip(page.viewportSize()!.width <= 860, 'the card comes from below');
    await page.emulateMedia({ reducedMotion });
    await openCard(page, { name: twoOpinions });
    await expectParts(page, twoOpinions);
    const card = cardOf(page, twoOpinions);
    const width = async () => (await card.boundingBox())!.width;
    const oldWord = card.locator('.old-word-before');
    if (reducedMotion === 'no-preference') await expect(oldWord).toBeVisible();
    await expect(oldWord).toBeHidden();
    expect(await width()).toBeGreaterThan(480);

    for (const view of ['related', 'cut'] as const) {
      await setState(page, { view });
      await expect(partsOf(page, twoOpinions)).toHaveCount(0);
      expect(await width(), view).toBeLessThanOrEqual(480);
      await setState(page, { view: 'explanation' });
      await expectParts(page, twoOpinions);
      expect(await width()).toBeGreaterThan(480);
    }
  });
}

test('columns grow with the letters', async ({ page }) => {
  test.skip(page.viewportSize()!.width <= 860, 'the groups stand below each other');
  await openCard(page, { name: fourOpinions });
  await expectParts(page, fourOpinions);
  await page.addStyleTag({ content: 'html { font-size: 200% }' });
  const card = cardOf(page, fourOpinions);
  for (const [width, height] of [[1440, 900], [1000, 800], [861, 800]] as const) {
    await page.setViewportSize({ width, height });
    expect((await measure(card)).narrowest, `at ${width}`).toBeGreaterThanOrEqual(320);
    await expectNothingTooWide(card);
  }
});

test('groups that do not fit beside the others go on below a line, in reach of the keyboard', async ({ page }) => {
  test.skip(page.viewportSize()!.width <= 860, 'they stand below each other');
  await page.setViewportSize({ width: 1440, height: 900 });
  await openCard(page, { name: fourOpinions });
  await expectParts(page, fourOpinions);
  await page.evaluate(() => document.fonts.ready);
  const card = cardOf(page, fourOpinions);
  expect((await measure(card)).inFirstRow).toBe(4);

  await page.setViewportSize({ width: 1000, height: 800 });
  expect((await measure(card)).inFirstRow).toBe(3);
  await expectNothingTooWide(card);
  const fourth = partsOf(page, fourOpinions).nth(3);
  expect(await hasLineAbove(page, fourth)).toBe(true);

  await card.locator('.card-content').evaluate((content) => (content.scrollTop = 0));
  await expect(text(fourth, words.more)).not.toBeInViewport();
  await tabTo(page, text(fourth, words.more));
  await expect(text(fourth, words.more)).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Enter');
  await expect(text(fourth, explanationOf(fourOpinions, 'it', 3).details)).toBeVisible();
});

/** Whether a line crosses the space between a group and those above it. */
async function hasLineAbove(page: Page, part: Locator) {
  const space = await part.evaluate((part) => {
    part.scrollIntoView({ block: 'start' });
    // Away from the edge, where something may lie over the card.
    for (let outer = part.parentElement; outer; outer = outer.parentElement) outer.scrollTop -= 150;

    // Of the text alone: the line itself may be an element of the group.
    const linesOf = (element: Element) => {
      const range = document.createRange();
      const { top, bottom } = element.getBoundingClientRect();
      const nodes = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      const lines: DOMRect[] = [];
      while (nodes.nextNode()) {
        range.selectNodeContents(nodes.currentNode);
        lines.push(...range.getClientRects());
      }
      // Chromium also counts what stands in a closed `<details>`, as if it lay below.
      return lines.filter(
        (line) => line.width > 1 && line.height > 1 && line.top >= top && line.bottom <= bottom,
      );
    };
    const { left, width } = part.getBoundingClientRect();
    const before = [...part.parentElement!.children].slice(0, [...part.parentElement!.children].indexOf(part));
    const above = Math.max(...before.flatMap(linesOf).map(({ bottom }) => bottom));
    const below = Math.min(...linesOf(part).map(({ top }) => top));
    return { x: left, width, y: above, height: below - above };
  });
  expect(space.height).toBeGreaterThan(1);

  const photo = await page.screenshot({ clip: space, scale: 'css' });
  const { data, width, height } = await pixelsOf(`data:image/png;base64,${photo.toString('base64')}`);
  const shades = Array.from({ length: width * height }, (_, at) => data[at * 3]! + data[at * 3 + 1]! + data[at * 3 + 2]!);
  const ground = [...shades].sort((a, b) => a - b)[Math.floor(shades.length / 2)]!;
  return Array.from({ length: height }, (_, y) => shades.slice(y * width, (y + 1) * width)).some(
    (row) => row.filter((shade) => Math.abs(shade - ground) > 50).length > width * 0.8,
  );
}

test('a line parts the groups that stand below each other', async ({ page }) => {
  test.skip(page.viewportSize()!.width > 860, 'they stand side by side');
  await openCard(page, { name: fourOpinions });
  await expectParts(page, fourOpinions);
  await page.evaluate(() => document.fonts.ready);
  await expectRest(cardOf(page, fourOpinions));

  for (const at of [1, 2, 3]) {
    expect(await hasLineAbove(page, partsOf(page, fourOpinions).nth(at)), `above group ${at + 1}`).toBe(true);
  }
});

test('every explanation of sources that disagree can be reached by keyboard', async ({ page }) => {
  const { explanations: id } = mostDisputed();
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

test('the chosen explanation shows in its group', async ({ page }) => {
  await openCard(page, { name: fourOpinions, explanation: 5 });
  await expectParts(page, fourOpinions, [0, 0, 1, 0]);
});

test('a step in one group makes its explanation the chosen one, and the other group keeps its place', async ({ page }) => {
  await openCard(page, { name: twoOpinions });
  const chosen = async () => (await getState(page)).explanation;
  const nextOf = (at: number) => nextIn(partsOf(page, twoOpinions).nth(at));

  await nextOf(1).click();
  await expectParts(page, twoOpinions, [0, 1]);
  expect(await chosen()).toBe(3);

  await nextOf(0).click();
  await expectParts(page, twoOpinions, [1, 1]);
  expect(await chosen()).toBe(2);

  // Another view of the card does not lose the places, and leaves the map the usual room.
  await setState(page, { view: 'related' });
  await expect(partsOf(page, twoOpinions)).toHaveCount(0);
  const { width } = page.viewportSize()!;
  if (width > 860) expect((await cardOf(page, twoOpinions).boundingBox())!.width).toBeLessThanOrEqual(480);
  await setState(page, { view: 'explanation' });
  await expectParts(page, twoOpinions, [1, 1]);
});

test('a step in one group leaves the details of another open', async ({ page }) => {
  await openCard(page, { name: twoOpinions });
  const [first, second] = [0, 1].map((at) => partsOf(page, twoOpinions).nth(at));
  const { details } = explanationOf(twoOpinions, 'it');
  await text(first!, words.more).click();
  await expect(text(first!, details)).toBeVisible();

  await nextIn(second!).click();
  await expect(text(second!, explanationOf(twoOpinions, 'it', 3).text)).toBeVisible();
  await expect(text(first!, details)).toBeVisible();
});

test('the next name starts with the first explanation of each group', async ({ page }) => {
  await openCard(page, { name: twoOpinions });
  for (const at of [0, 1]) await nextIn(partsOf(page, twoOpinions).nth(at)).click();
  await expectParts(page, twoOpinions, [1, 1]);

  // Its second group holds only one.
  await setState(page, { name: fourOpinions, explanation: 0 });
  await expectParts(page, fourOpinions);

  await setState(page, { name: twoOpinions, explanation: 0 });
  await expectParts(page, twoOpinions);
});

test('a step shows the beginning of the next text, also from a button out of sight', async ({ page }) => {
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 600 });
  await openCard(page, { name: madeUp.oneOpinionLeft.id });
  const card = cardOf(page, madeUp.oneOpinionLeft.id);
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

test('a step from a button at the lower edge shows the beginning of the next text', async ({ page }) => {
  test.skip(page.viewportSize()!.width > 860, 'the buttons stand at the top of the columns');
  await openCard(page, { name: fourOpinions });
  await expectParts(page, fourOpinions);
  const card = cardOf(page, fourOpinions);
  await expectRest(card);
  const third = partsOf(page, fourOpinions).nth(2);
  const isAtEdge = await nextIn(third).evaluate((button) => {
    const content = button.closest('.card-content')!;
    const wayToEdge = () => button.getBoundingClientRect().bottom - content.getBoundingClientRect().bottom;
    content.scrollTop += wayToEdge();
    return Math.abs(wayToEdge()) < 2;
  });
  expect(isAtEdge).toBe(true);

  await nextIn(third).press('Enter');
  const next = await text(third, explanationOf(fourOpinions, 'it', 5).text).boundingBox();
  const edge = await card.locator('.card-content').boundingBox();
  // Two lines of it at least.
  expect(edge!.y + edge!.height - next!.y).toBeGreaterThan(48);
  await expect(nextIn(third)).toBeInViewport({ ratio: 1 });
});

test('a step from a button well in sight does not move the card, and its arrows point backwards and forwards', async ({ page }) => {
  const { width } = page.viewportSize()!;
  // Low enough for the card to scroll, and high enough for the button and the text below it.
  await page.setViewportSize({ width, height: width > 860 ? 600 : 700 });
  const { id } = madeUp.opinionsThatFit;
  await openCard(page, { name: id });
  const card = cardOf(page, id);
  await expectOnly(card, id, [0, 1, 2], 0);
  await expectRest(card);
  const scrolled = () => card.locator('.card-content').evaluate((content) => [content.scrollTop, content.scrollHeight > content.clientHeight]);
  expect(await scrolled()).toEqual([0, true]);

  await nextIn(card).press('Enter');
  await expectOnly(card, id, [0, 1, 2], 1);
  expect(await scrolled()).toEqual([0, true]);

  /** How far the tip of an arrow lies to the right of its ends. */
  const reach = (button: Locator) =>
    button.locator('path').evaluate((path: SVGPathElement) => {
      const onScreen = (length: number) => path.getPointAtLength(length).matrixTransform(path.getScreenCTM()!);
      return onScreen(path.getTotalLength() / 2).x - onScreen(0).x;
    });
  expect(await reach(previousIn(card))).toBeLessThan(0);
  expect(await reach(nextIn(card))).toBeGreaterThan(0);
});

test('the card with four groups leaves the buttons of the map free', async ({ page }) => {
  test.setTimeout(3 * patience);
  await openCard(page, { name: fourOpinions, withMap: true });
  await expectMap(page);
  await expectParts(page, fourOpinions);

  const own = page.viewportSize()!;
  for (const size of own.width > 860 ? [own, { width: 1000, height: 800 }, { width: 1000, height: 480 }] : [own]) {
    await test.step(`at ${size.width}x${size.height}`, async () => {
      await page.setViewportSize(size);
      await expectRest(cardOf(page, fourOpinions));
      for (const name of [mapWords.closer, mapWords.farther, mapWords.wholeValley]) {
        await expectInReach(page.getByRole('button', { name, exact: true }));
      }
      await expectInReach(page.getByRole('link', { name: '© OpenStreetMap', exact: true }));
      await expectInReach(cardOf(page, fourOpinions).getByRole('button', { name: close, exact: true }));
    });
  }
});

test('the card of sources that disagree passes the accessibility rules', async ({ page }) => {
  await openCard(page, { name: fourOpinions });
  await expectParts(page, fourOpinions);
  await expectAccessible(cardOf(page, fourOpinions));
});

for (const language of languages) {
  test(`explanations in ${language} that agree show one at a time`, async ({ page }) => {
    const { card: words } = texts[language].names;
    const all = explanationsOf(agreed, language);
    await openCard(page, { language, name: agreed });
    const card = cardOf(page, agreed);

    await expect(text(card, position(1, all.length, words))).toBeVisible();
    await expect(text(card, all[0]!.text)).toBeVisible();

    await card.getByRole('button', { name: words.next, exact: true }).click();
    await expect(text(card, position(2, all.length, words))).toBeVisible();
    await expect(text(card, all[1]!.text)).toBeVisible();
    await expect(text(card, words.sourcesDisagree)).toHaveCount(0);
  });
}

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

test('the one opinion that is left of a dispute shows one explanation at a time', async ({ page }) => {
  const { id } = madeUp.oneOpinionLeft;
  await openCard(page, { name: id });
  const card = cardOf(page, id);
  await expectOnly(card, id, [0, 1], 0);
  await expect(text(card, words.sourcesDisagree)).toHaveCount(0);
  await nextIn(card).click();
  await expectOnly(card, id, [0, 1], 1);
});
