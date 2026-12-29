import { test } from '@playwright/test';
import it from '../../src/texts/it.json' with { type: 'json' };
import { cardOf, data, explanationOf, nameOf } from '../component/card';
import { address, comeCloser, differentPixels, expect, expectMap, patience, photographAtRest } from '../component/map';

test.describe.configure({ timeout: 4 * patience });
// The camera then takes its new place at once.
test.use({ contextOptions: { reducedMotion: 'reduce' }, actionTimeout: patience });

const { search } = it.names;

const names: { id: string[]; name: string[]; status: number[]; words: { status: string[] } } = data('names.json');
/** Nobody found it on a map, and no other place has its name. Whichever comes first: a later release may find it. */
const notFound = names.id.find(
  (_, at) =>
    names.words.status[names.status[at]!] === 'not_found' &&
    names.name.filter((name) => name === names.name[at]).length === 1,
)!;

test('the search opens a name that is on no map, and the map stays where it is', async ({ page }) => {
  await page.goto(address);
  await expectMap(page);
  // The names bring their points onto the map, which must not come between the two photos.
  await expect(page.getByRole('main').getByRole('button', { name: it.names.filter.open })).toBeVisible();

  // Away from the start, so that a way back to it would show too.
  const before = await comeCloser(page);

  await page.getByRole('combobox', { name: search.label, exact: true }).fill(nameOf(notFound));
  // The name that is the text itself comes first.
  await expect(page.getByRole('option').first()).toContainText(nameOf(notFound));
  await page.keyboard.press('Enter');

  await expect(page).toHaveURL(`${address}#nom=${notFound}`);
  const card = cardOf(page, notFound);
  await expect(card.getByText(explanationOf(notFound, 'it').text, { exact: true })).toBeVisible();
  await expect(card.getByText(it.noPoint.not_found, { exact: true })).toBeVisible();
  expect(await differentPixels(before, await photographAtRest(page))).toBe(0);
});
