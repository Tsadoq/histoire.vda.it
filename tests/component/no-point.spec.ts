import { readFileSync } from 'node:fs';
import { test, type Page } from '@playwright/test';
import { languages } from '../../src/languages';
import { mapSize } from '../../src/map/ground';
import { readHeights } from '../../src/map/heights';
import en from '../../src/texts/en.json' with { type: 'json' };
import fr from '../../src/texts/fr.json' with { type: 'json' };
import it from '../../src/texts/it.json' with { type: 'json' };
import { cardOf, data, explanationOf, factOf, openCard, setState } from './card';
import { address, expect, patience } from './map';

const texts = { it, fr, en };
const { cut, card: cardTexts } = it.names;

const dataset: {
  id: string[];
  x: (number | null)[];
  y: (number | null)[];
  height: (number | null)[];
  status: number[];
  agreement: number[];
  words: { status: string[]; agreement: string[] };
} = data('names.json');
const rows = dataset.id.map((id, at) => ({
  id,
  x: dataset.x[at]!,
  y: dataset.y[at]!,
  height: dataset.height[at]!,
  status: dataset.words.status[dataset.status[at]!]!,
  isDisputed: dataset.words.agreement[dataset.agreement[at]!] === 'conflicting',
}));
type Row = (typeof rows)[number];
const placed = rows.filter(({ x }) => x !== null);
const unplaced = rows.filter(({ x }) => x === null);

/** One name for each reason that the release has. Where its sources disagree, the card must still give it only once. */
const withoutPoint = [...new Set(unplaced.map(({ status }) => status))].map((status) => {
  const all = unplaced.filter((row) => row.status === status);
  return { status: status as keyof typeof it.noPoint, id: (all.find((row) => row.isDisputed) ?? all[0]!).id };
});

const heights = readFileSync(new URL('../../public/data/heights.bin', import.meta.url));
const { columns, rows: lines, metres } = await readHeights(new Response(heights));
/** Whether one of the four cells of the terrain around a place has ground. */
const reachesGround = ({ x, y }: Row) => {
  const column = Math.floor((x / mapSize.width) * (columns - 1));
  const line = Math.floor((y / mapSize.height) * (lines - 1));
  return [column, column + 1].some(
    (c) => c >= 0 && c < columns && [line, line + 1].some((l) => metres[l * columns + c]! > 0),
  );
};

/** For each case that the release has, its first place. */
const pick = (from: Row[], cases: Record<string, (row: Row) => boolean>) =>
  Object.entries(cases).flatMap(([which, fits]) => {
    const row = from.find(fits);
    return row ? [{ name: `${row.id}, ${which}`, id: row.id }] : [];
  });
const outside = pick(placed.filter((row) => !reachesGround(row)), {
  'without a height': ({ height }) => height === 0,
  'whose height is known': ({ height }) => height > 0,
  approximate: ({ status }) => status === 'approximate',
  'east of the grid': ({ x }) => x > mapSize.width,
});
const oneOutside = outside[0]!.id;
const inside = pick(placed.filter(reachesGround), {
  located: ({ status, height }) => status === 'located' && height > 0,
  approximate: ({ status }) => status === 'approximate',
  'for which `names.json` has the height 0': ({ height }) => height === 0,
});

for (const language of languages) {
  test(`the card in ${language} says why a name has no point`, async ({ page }) => {
    const { names, noPoint } = texts[language];
    await openCard(page, { language });

    for (const { status, id } of withoutPoint) {
      await setState(page, { name: id });
      const card = cardOf(page, id);
      await expect(card.getByText(explanationOf(id, language).text, { exact: true })).toBeVisible();
      await expect(factOf(card, names.kindLabel).first()).toBeVisible();

      await expect(card.getByText(noPoint[status], { exact: true })).toBeVisible();
      for (const [other, reason] of Object.entries(noPoint)) {
        await expect(card.getByText(reason, { exact: true })).toHaveCount(other === status ? 1 : 0);
      }
    }
  });
}

test('the card of a name with a point gives no reason', async ({ page }) => {
  await openCard(page, {});
  for (const { id } of inside) {
    await setState(page, { name: id });
    const card = cardOf(page, id);
    await expect(card.getByText(explanationOf(id, 'it').text, { exact: true }).first()).toBeVisible();
    for (const reason of [...Object.values(it.noPoint), cut.outside]) {
      await expect(card.getByText(reason, { exact: true })).toHaveCount(0);
    }
  }
});

// On the page itself, because only its program knows where the terrain has ground.
test.describe('the cut', () => {
  test.describe.configure({ timeout: 4 * patience });

  /** Opens the card by a link. Within the open page only the part from `#` on changes, and the terrain stays loaded. */
  async function follow(page: Page, id: string) {
    await page.goto(`${address}#nom=${id}`);
    const card = cardOf(page, id);
    await expect(card.getByText(explanationOf(id, 'it').text, { exact: true }).first()).toBeVisible();
    return { card, reason: card.getByText(cut.outside, { exact: true }) };
  }

  /** After this the page has read the terrain, so that a missing reason is not only a late one. */
  async function openOutside(page: Page) {
    await expect((await follow(page, oneOutside)).reason).toBeVisible();
  }

  test('is not offered outside the terrain, and the card says why', async ({ page }) => {
    for (const { name, id } of outside) {
      const { card, reason } = await follow(page, id);
      await expect(reason, name).toBeVisible();
      await expect(reason, name).toHaveCount(1);
      await expect(card.getByText(cardTexts.views.cut, { exact: true }), name).toHaveCount(0);
    }
  });

  test('is not offered for a name without a point, whose card gives only that reason', async ({ page }) => {
    await openOutside(page);
    for (const { status, id } of withoutPoint) {
      const { card, reason } = await follow(page, id);
      await expect(card.getByText(it.noPoint[status], { exact: true })).toBeVisible();
      await expect(card.getByText(cardTexts.views.cut, { exact: true })).toHaveCount(0);
      await expect(reason).toHaveCount(0);
    }
  });

  test('is not refused where the terrain has ground', async ({ page }) => {
    await openOutside(page);
    for (const { name, id } of inside) {
      const { reason } = await follow(page, id);
      await expect(reason, name).toHaveCount(0);
    }
  });
});
