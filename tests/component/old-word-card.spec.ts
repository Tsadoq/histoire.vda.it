import { expect, test, type Page } from '@playwright/test';
import it from '../../src/texts/it.json' with { type: 'json' };
import { cardOf, explanationOf, fileOf, nameOf, openCard, setState } from './card';

test.skip(({ viewport }) => viewport!.width <= 860, 'the same at every width');

const montClapier = 'vda-01131';

/** The heading of the card, which screen readers hear as a sentence that ends with the name where an old word turns into it. */
const headingOf = (page: Page, id: string) =>
  cardOf(page, id).getByRole('heading', { name: new RegExp(`${nameOf(id)}$`) });

/** Opens the card and counts, frame by frame, how often its name starts to move. */
async function open(page: Page, id: string) {
  await page.addInitScript(() => {
    const seen = new WeakSet<Animation>();
    const counted = { runs: 0 };
    Object.assign(window, { counted });
    const look = () => {
      const fresh = document.getAnimations().filter((animation) => {
        const { target } = animation.effect as KeyframeEffect;
        return !seen.has(animation) && target?.closest('h2');
      });
      fresh.forEach((animation) => seen.add(animation));
      if (fresh.length) counted.runs++;
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  await openCard(page, { name: id });
}

const runs = (page: Page) =>
  page.evaluate(async () => {
    for (let frame = 0; frame < 5; frame++) await new Promise((resolve) => requestAnimationFrame(resolve));
    return (window as unknown as { counted: { runs: number } }).counted.runs;
  });

test('the old word turns into the name once for each card that opens', async ({ page }) => {
  await open(page, montClapier);
  await expect(headingOf(page, montClapier)).toBeVisible();
  await expect.poll(() => runs(page)).toBe(1);

  await setState(page, { view: 'related' });
  await setState(page, { view: 'explanation' });
  await expect(headingOf(page, montClapier)).toBeVisible();
  expect(await runs(page)).toBe(1);

  const presRionds = 'vda-01536';
  await setState(page, { name: presRionds });
  await expect(headingOf(page, presRionds)).toBeVisible();
  await expect.poll(() => runs(page)).toBe(2);
});

test('the old word turns into the name again for the next explanation, even from the same word', async ({ page }) => {
  const chatelArgent = 'vda-00380';
  await open(page, chatelArgent);
  await expect(headingOf(page, chatelArgent)).toBeVisible();
  await expect.poll(() => runs(page)).toBe(1);

  await setState(page, { explanation: 1 });
  await expect.poll(() => runs(page)).toBe(2);
  await expect(headingOf(page, chatelArgent)).toBeVisible();
});

test('the name stands still when the explanation concerns another name of the place', async ({ page }) => {
  const arc = 'vda-02132';
  await open(page, arc);
  const { given } = explanationOf(arc, 'it');
  await expect(cardOf(page, arc).getByText(it.names.card.aboutName.replace('{name}', given!))).toBeVisible();
  await expect(cardOf(page, arc).getByRole('heading', { name: nameOf(arc), exact: true })).toBeVisible();
  expect(await runs(page)).toBe(0);
});

test('the name does not show before its old word, but it does when the explanation is lost', async ({ page }) => {
  let lose!: () => void;
  const lost = new Promise<void>((resolve) => (lose = resolve));
  await page.route(`**/data/${fileOf(montClapier, 'it')}`, async (route) => {
    await lost;
    await route.abort();
  });
  await openCard(page, { name: montClapier });
  const card = cardOf(page, montClapier);
  await expect(card.getByText(it.names.card.loading, { exact: true })).toBeVisible();
  await expect(card.locator('h2')).toBeHidden();

  lose();
  await expect(card.getByText(it.names.card.failed, { exact: true })).toBeVisible();
  await expect(card.getByRole('heading', { name: nameOf(montClapier), exact: true })).toBeVisible();
});
