import { test } from '@playwright/test';
import fr from '../../src/texts/fr.json' with { type: 'json' };
import { cardOf, data, explanationOf, factOf, openCard, setState } from './card';
import { expect } from './map';

const dataset: {
  id: string[];
  x: (number | null)[];
  status: number[];
  agreement: number[];
  words: { status: string[]; agreement: string[] };
} = data('names.json');
const rows = dataset.id.map((id, at) => ({
  id,
  x: dataset.x[at]!,
  status: dataset.words.status[dataset.status[at]!]!,
  isDisputed: dataset.words.agreement[dataset.agreement[at]!] === 'conflicting',
}));
const unplaced = rows.filter(({ x }) => x === null);

/** One name for each reason that the release has. Where its sources disagree, the card must still give it only once. */
const withoutPoint = [...new Set(unplaced.map(({ status }) => status))].map((status) => {
  const all = unplaced.filter((row) => row.status === status);
  return { status: status as keyof typeof fr.noPoint, id: (all.find((row) => row.isDisputed) ?? all[0]!).id };
});

const withPoint = ['located', 'approximate'].flatMap((status) => rows.find((row) => row.status === status) ?? []);

// In French, because all other tests of the card are in Italian.
test('the card says why a name has no point, and nothing of it for a name that has one', async ({ page }) => {
  const reasons = Object.values(fr.noPoint);
  await openCard(page, { language: 'fr' });
  for (const { status, id } of withoutPoint) {
    await setState(page, { name: id });
    const card = cardOf(page, id);
    await expect(card.getByText(explanationOf(id, 'fr').text, { exact: true })).toBeVisible();
    await expect(factOf(card, fr.names.kindLabel).first()).toBeVisible();

    await expect(card.getByText(fr.noPoint[status], { exact: true })).toBeVisible();
    for (const reason of reasons) {
      await expect(card.getByText(reason, { exact: true })).toHaveCount(reason === fr.noPoint[status] ? 1 : 0);
    }
  }

  for (const { id } of withPoint) {
    await setState(page, { name: id });
    const card = cardOf(page, id);
    await expect(card.getByText(explanationOf(id, 'fr').text, { exact: true }).first()).toBeVisible();
    for (const reason of reasons) {
      await expect(card.getByText(reason, { exact: true })).toHaveCount(0);
    }
  }
});
