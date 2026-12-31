import { test, type Page } from '@playwright/test';
import it from '../../src/texts/it.json' with { type: 'json' };
import { address, expect, patience } from '../component/map';

// The map is built at the same time and can hold up the page.
test.describe.configure({ timeout: 3 * patience });

const { search, notOnMap } = it.names;
const fieldOf = (page: Page) => page.getByRole('combobox', { name: search.label, exact: true });
const resultsOf = (page: Page) => page.getByRole('listbox', { name: search.label, exact: true }).getByRole('option');
const countOf = (page: Page, count: number) =>
  page.getByRole('status').getByText(search.results.other.replace('{count}', `${count}`), { exact: true });

const readNames = async (page: Page) => (await page.request.get('/data/names.json')).json();

/** Gives the page made-up places in the file of the names, each with its other names; the last has no point on the map, and none has to do with plants. Returns their ids and their commune. */
async function makeUp(page: Page, ...places: string[][]) {
  const names = await readNames(page);
  const rows: number[] = names.id.map((_: string, row: number) => row);
  const onMap = rows.filter((row) => names.x[row] !== null);
  const made = [...onMap.slice(0, places.length - 1), rows.find((row) => names.x[row] === null)!];

  names.name.fill('Abc');
  names.otherNames.fill([]);
  made.forEach((row, at) => {
    [names.name[row], ...names.otherNames[row]] = places[at]!;
    names.themes[row] = [names.words.themes.findIndex((theme: string) => theme !== 'plant')];
    names.communes[row] = [0];
  });
  await page.route('**/data/names.json', (route) => route.fulfill({ json: names }));
  return { ids: made.map((row): string => names.id[row]), commune: names.words.communes[0] as string };
}

test('the keyboard opens the second name of a search, whatever the filter', async ({ page }) => {
  const { ids } = await makeUp(page, ['Beauregard'], ['Chapuis / Beauregard']);
  await page.goto(`${address}#theme=plant`);
  await fieldOf(page).focus();
  await page.keyboard.type('beauregard');

  const results = resultsOf(page);
  await expect(results).toHaveCount(2);
  await expect(countOf(page, 2)).toHaveCount(1);
  await expect(results.nth(0)).not.toContainText(notOnMap);
  await expect(results.nth(1)).toContainText('Chapuis / Beauregard');
  await expect(results.nth(1)).toContainText(notOnMap);

  await page.keyboard.press('ArrowDown');
  await expect(results.nth(1)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');

  await expect(page).toHaveURL(`${address}#nom=${ids[1]}&theme=plant`);
});

test.describe('with a finger', { tag: '@phone' }, () => {
  test.use({ hasTouch: true });

  test('a result found by another name shows that name and its commune, and a tap opens it', async ({ page }) => {
    const { ids, commune } = await makeUp(page, ['Gettaz', 'Djètta', 'Getta (Champdepraz)'], ['Verres']);
    await page.goto(address);
    await fieldOf(page).tap();
    await page.keyboard.type('champdepraz');

    const result = resultsOf(page).filter({ hasText: 'Gettaz' });
    await expect(result).toContainText(search.otherName.replace('{name}', 'Getta (Champdepraz)'));
    await expect(result).toContainText(commune);
    await result.tap();

    await expect(page).toHaveURL(`${address}#nom=${ids[0]}`);
    await expect(resultsOf(page)).toHaveCount(0);
    await expect(fieldOf(page)).toHaveValue('');
  });
});

test('a text typed before the program has started is searched for then, one without a result shows how to go on, and Escape closes the results', async ({ page, context }) => {
  // In a page of its own, and softly, so that a fault here does not hide those below.
  await test.step('a text typed before the program has started is searched for then', async () => {
    const tab = await context.newPage();
    await makeUp(tab, ['Beauregard'], ['Verres']);
    const program = /\.js$/;
    let release = () => {};
    const released = new Promise<void>((resolve) => (release = resolve));
    await tab.route(program, async (route) => {
      await released;
      await route.fallback();
    });
    const asked = tab.waitForRequest(program);
    await tab.goto(address, { waitUntil: 'commit' });
    await asked;
    await fieldOf(tab).fill('beauregard');

    release();

    await expect.soft(resultsOf(tab)).toHaveCount(1);
    await tab.close();
  });

  await test.step('a text that no name holds shows how to go on, and Escape closes the results of another', async () => {
    const [name] = (await readNames(page)).name;
    await page.goto(address);
    await fieldOf(page).fill('xyzxyz');
    await expect(page.getByText(search.noResult, { exact: true })).toBeVisible();
    await expect(resultsOf(page)).toHaveCount(0);

    await fieldOf(page).fill(name);
    await expect(resultsOf(page).filter({ hasText: name }).first()).toBeVisible();

    await page.keyboard.press('Escape');

    await expect(resultsOf(page)).toHaveCount(0);
    await expect(fieldOf(page)).toBeFocused();
    await expect(fieldOf(page)).toHaveValue(name);
  });
});
