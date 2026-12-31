import { expect, test, type Page } from '@playwright/test';
import it from '../../src/texts/it.json' with { type: 'json' };
import { cardOf, fileOf, nameOf, openCard, setState } from './card';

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

test('the old word turns into the name once for each card and further explanation, and the name shows before it only when the explanation is lost', async ({ page, context }) => {
  test.slow();
  // In a page of its own, and softly, so that a fault here does not hide those below.
  await test.step('the name does not show before its old word, but it does when the explanation is lost', async () => {
    const tab = await context.newPage();
    let lose!: () => void;
    const lost = new Promise<void>((resolve) => (lose = resolve));
    await tab.route(`**/data/${fileOf(montClapier, 'it')}`, async (route) => {
      await lost;
      await route.abort();
    });
    await openCard(tab, { name: montClapier });
    const card = cardOf(tab, montClapier);
    await expect.soft(card.getByText(it.names.card.loading, { exact: true })).toBeVisible();
    await expect.soft(card.locator('h2')).toBeHidden();

    lose();
    await expect.soft(card.getByText(it.names.card.failed, { exact: true })).toBeVisible();
    await expect.soft(card.getByRole('heading', { name: nameOf(montClapier), exact: true })).toBeVisible();
    await tab.close();
  });

  await test.step('the old word turns into the name once for each card that opens and each further explanation', async () => {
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

    // Its first two explanations have the same word.
    const chatelArgent = 'vda-00380';
    await setState(page, { name: chatelArgent });
    await expect(headingOf(page, chatelArgent)).toBeVisible();
    await expect.poll(() => runs(page)).toBe(3);
    await setState(page, { explanation: 1 });
    await expect.poll(() => runs(page)).toBe(4);
    await expect(headingOf(page, chatelArgent)).toBeVisible();
  });
});
