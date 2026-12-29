import { test, type Page } from '@playwright/test';
import { counted } from '../../src/number';
import it from '../../src/texts/it.json' with { type: 'json' };
import { tabTo } from '../component/keyboard';
import { address, expect, expectMap, patience, photograph, pixelsOf, withoutTransitions } from '../component/map';
import { choiceShowing, shownBy } from '../filter-choices';

test.describe.configure({ timeout: 6 * patience });
test.use({ contextOptions: { reducedMotion: 'reduce' } });

const { filter } = it.names;

const opener = (page: Page) => page.getByRole('main').getByRole('button', { name: new RegExp(`^${filter.open}\\b`) });
const panel = (page: Page) => page.getByRole('dialog', { name: filter.title, exact: true });

/** How many pixels differ between two photos of the map. */
async function difference(...photos: [string, string]) {
  const [one, other] = await Promise.all(photos.map(pixelsOf));
  let differs = 0;
  for (let at = 0; at < one!.data.length; at += 3) {
    if ([0, 1, 2].some((c) => Math.abs(one!.data[at + c]! - other!.data[at + c]!) > 40)) differs++;
  }
  return differs;
}

test('the keyboard chooses a theme, and the map keeps only its points', async ({ page, context }) => {
  const names = await (await page.request.get('/data/names.json')).json();
  const { themes, kinds, languages } = choiceShowing(names, 0);
  const bare = await context.newPage();
  await withoutTransitions(bare);
  await bare.goto(`${address}#theme=${themes}&kind=${kinds}&language=${languages}`);
  await expectMap(bare);
  await expect(bare.getByRole('status').filter({ hasText: filter.noMatch })).toBeVisible();
  const ground = await photograph(bare, 'canvas.map');
  await bare.close();

  await withoutTransitions(page);
  await page.goto(address);
  await expectMap(page);
  const points = async () => difference(await photograph(page, 'canvas.map'), ground);
  await expect.poll(points).toBeGreaterThan(1000);
  const all = await points();

  await tabTo(page, opener(page));
  await page.keyboard.press('Space');
  await expect(panel(page)).toBeVisible();
  const animals = panel(page).getByRole('button', { name: new RegExp(`^${it.themes.animal.name}\\W`) });
  await tabTo(page, animals);
  await page.keyboard.press('Space');
  await expect(animals).toHaveAttribute('aria-pressed', 'true');

  await page.keyboard.press('Escape');
  await expect(panel(page)).toBeHidden();
  await expect(opener(page)).toBeFocused();

  const number = shownBy(names, { themes: ['animal'] });
  const says = counted('it', filter.count, number);
  await expect(page.getByRole('status').filter({ hasText: says })).toBeVisible();
  expect(new URL(page.url()).hash).toBe('#theme=animal');
  // Few names are about an animal.
  await expect.poll(points).toBeLessThan(all / 3);
  expect(await points()).toBeGreaterThan(0);
});

test('the buttons of the map can be used beside the open panel', async ({ page }) => {
  await page.goto(address);
  await expectMap(page);
  await opener(page).click();
  await expect(panel(page)).toBeVisible();

  const { closer, farther, wholeValley } = it.names.map;
  for (const name of [closer, farther, wholeValley]) {
    // A trial does all the checks of a click, such as what lies on top, without the click.
    await page.getByRole('button', { name, exact: true }).click({ trial: true, timeout: patience });
  }
});
