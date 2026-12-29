import { test, type Locator, type Page } from '@playwright/test';
import it from '../../src/texts/it.json' with { type: 'json' };
import { tabTo } from '../component/keyboard';
import { address, expect, patience } from '../component/map';

// The map is built at the same time and can hold up the page.
test.describe.configure({ timeout: 3 * patience });

const { search, notOnMap } = it.names;
const namesFile = '**/data/names.json';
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
  await page.route(namesFile, (route) => route.fulfill({ json: names }));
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

test('a result found by another name shows that name and its commune, and a click opens it', async ({ page }) => {
  const { ids, commune } = await makeUp(page, ['Gettaz', 'Djètta', 'Getta (Champdepraz)'], ['Verres']);
  await page.goto(address);
  await fieldOf(page).fill('champdepraz');

  const result = resultsOf(page).filter({ hasText: 'Gettaz' });
  await expect(result).toContainText(search.otherName.replace('{name}', 'Getta (Champdepraz)'));
  await expect(result).toContainText(commune);
  await result.click();

  await expect(page).toHaveURL(`${address}#nom=${ids[0]}`);
  await expect(resultsOf(page)).toHaveCount(0);
  await expect(fieldOf(page)).toHaveValue('');
});

test('a text that no name holds shows how to go on', async ({ page }) => {
  await page.goto(address);
  await fieldOf(page).fill('xyzxyz');

  await expect(page.getByText(search.noResult, { exact: true })).toBeVisible();
  await expect(resultsOf(page)).toHaveCount(0);
});

test('Escape closes the results and the field stays ready', async ({ page }) => {
  const [name] = (await readNames(page)).name;
  await page.goto(address);
  await fieldOf(page).fill(name);
  await expect(resultsOf(page).filter({ hasText: name }).first()).toBeVisible();

  await page.keyboard.press('Escape');

  await expect(resultsOf(page)).toHaveCount(0);
  await expect(fieldOf(page)).toBeFocused();
  await expect(fieldOf(page)).toHaveValue(name);
});

test('the arrow keys reach every result of a long list', async ({ page }) => {
  const places = Array.from({ length: 30 }, (_, at) => [`Mont ${at + 10}`]);
  const { ids } = await makeUp(page, ...places);
  await page.goto(address);
  await fieldOf(page).fill('mont');
  await expect(countOf(page, places.length)).toBeVisible();
  for (let step = 1; step < places.length; step++) await page.keyboard.press('ArrowDown');

  const active = resultsOf(page).and(page.getByRole('option', { selected: true }));
  await expect(active).toContainText(places.at(-1)![0]!);
  // The scrolling may stop a part of a pixel early.
  await expect(active).toBeInViewport({ ratio: 0.95 });
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(`${address}#nom=${ids.at(-1)}`);
});

const filterOf = (page: Page) => page.locator('.filter-bar');
const openerOf = (page: Page) => filterOf(page).getByRole('button', { name: it.names.filter.open });

test('the filter makes way for the results, and the keyboard still gets to it', async ({ page }) => {
  await makeUp(page, ['Beauregard'], ['Verres']);
  await page.goto(address);
  await expect(openerOf(page)).toBeVisible();
  await fieldOf(page).fill('beauregard');
  await expect(resultsOf(page)).toHaveCount(1);
  await expect(filterOf(page)).toHaveCSS('opacity', '0');

  await tabTo(page, openerOf(page));
  await expect(resultsOf(page)).toHaveCount(0);
  await expect(filterOf(page)).toHaveCSS('opacity', '1');
});

test('the message of a lost map covers neither the search nor the filter', async ({ page }) => {
  await page.route('**/data/heights.bin', (route) => route.abort());
  await page.goto(address);
  const message = page.getByRole('alert');
  await expect(message).toHaveText(it.names.map.failed);
  await expect(openerOf(page)).toBeVisible();

  const boxOf = async (target: Locator) => (await target.boundingBox())!;
  const own = page.viewportSize()!;
  const phones = [
    { width: 844, height: 390 },
    { width: 640, height: 340 },
    { width: 320, height: 568 },
  ];
  for (const size of own.width > 860 ? [own] : [own, ...phones]) {
    await page.setViewportSize(size);
    const [map, box] = [await boxOf(page.getByRole('main')), await boxOf(message)];
    const where = `at ${size.width}x${size.height}`;
    expect(box.y + box.height, `${where}, on the map`).toBeLessThanOrEqual(map.y + map.height);
    for (const part of [fieldOf(page), openerOf(page), page.locator('.filter-line')]) {
      const other = await boxOf(part);
      const apart =
        box.x + box.width <= other.x ||
        other.x + other.width <= box.x ||
        box.y + box.height <= other.y ||
        other.y + other.height <= box.y;
      expect(apart, `${where}, beside ${part}`).toBe(true);
    }
  }
});

// So low is a window of 1280x1024 at 400 %.
test('in a low window the keyboard shows each result as a whole', async ({ page }) => {
  // About as long as the longest results of the dataset.
  const long = 'Barbeston (Mont Barbeston / Pointe de Deux Heures / Pointe de Douze Heures / Cimes Blanches)';
  const places = [1, 2, 3].map((at) => [`Barbeston ${at}`, long]);
  await makeUp(page, ...places, ['Verres']);
  await page.setViewportSize({ width: 320, height: 256 });
  await page.goto(address);
  await fieldOf(page).fill('mont barbeston');

  for (const [name] of places) {
    const active = resultsOf(page).and(page.getByRole('option', { selected: true }));
    await expect(active).toContainText(name!);
    await expect(active).toBeInViewport({ ratio: 0.95 });
    await page.keyboard.press('ArrowDown');
  }
});

for (const [what, held] of [
  ['program has started', /\.js$/],
  ['names have loaded', namesFile],
] as const) {
  test(`a text typed before the ${what} is searched for then`, async ({ page }) => {
    await makeUp(page, ['Beauregard'], ['Verres']);
    let release = () => {};
    const released = new Promise<void>((resolve) => (release = resolve));
    await page.route(held, async (route) => {
      await released;
      await route.fallback();
    });
    const asked = page.waitForRequest(held);
    await page.goto(address, { waitUntil: 'commit' });
    await asked;
    await fieldOf(page).fill('beauregard');
    await expect(page.getByText(search.noResult, { exact: true })).toHaveCount(0);

    release();

    await expect(resultsOf(page)).toHaveCount(1);
  });
}
