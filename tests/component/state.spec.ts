import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { fromAddress, type openState, type State } from '../../src/names/state';

const source = new URL('../../src/names/state.ts', import.meta.url);

// The newest dataset may have dropped a name that a test opens.
const names = {
  id: Array.from({ length: 16 }, (_, row) => `vda-${String(row + 1).padStart(5, '0')}`),
  words: { kind: ['mountain', 'water'], themes: ['animal', 'plant'], languages: ['latin'] },
};

declare global {
  /** The started state, and what it told its listener, in order. */
  var opened: { state: ReturnType<typeof openState>; told: State[] };
}

/** Starts the state in a page that does not use it itself. */
async function open(page: Page, hash = '') {
  // The browser gets the source without its types, so it must import nothing at run time.
  const body = stripTypeScriptTypes(readFileSync(source, 'utf8'));
  await page.route('/state.js', (route) => route.fulfill({ contentType: 'text/javascript', body }));
  await page.route('/data/names.json', (route) => route.fulfill({ json: names }));
  await page.goto(`/it/credits/${hash}`);
  await start(page);
}

const start = (page: Page) =>
  page.evaluate(async (file) => {
    const { openState } = await import(file);
    const state: typeof opened.state = openState(await (await fetch('/data/names.json')).json());
    const told: State[] = [];
    state.subscribe((now) => told.push(now));
    window.opened = { state, told };
  }, '/state.js');

const set = (page: Page, change: Partial<State>) =>
  page.evaluate((change) => opened.state.set(change), change);
const get = (page: Page) => page.evaluate(() => opened.state.get());
const lastTold = (page: Page) => page.evaluate(() => opened.told.at(-1));

const hashOf = (page: Page) => new URL(page.url()).hash;
/** What the address says, whatever the order of its parts. */
const inAddress = (page: Page) => fromAddress(hashOf(page), names);

const soft = expect.configure({ soft: true });

const choice = { themes: ['plant', 'animal'], kinds: ['mountain'], name: 'vda-00014' };
const link = '#nom=vda-00014&theme=plant&theme=animal&kind=mountain';

test('a link shows the same in another tab and in one that is open, where its card can be closed', async ({ page, context }) => {
  await open(page);
  expect(await get(page)).toEqual({
    themes: [],
    kinds: [],
    languages: [],
    colourBy: 'themes',
    name: undefined,
    explanation: 0,
    view: 'explanation',
    panel: undefined,
    form: 'buttons',
  });

  await set(page, choice);
  const shared = await get(page);
  expect(shared).toMatchObject(choice);
  expect(await lastTold(page)).toEqual(shared);
  expect(hashOf(page)).toBe(link);

  const other = await context.newPage();
  await open(other, hashOf(page));
  expect(await get(other)).toEqual(shared);

  // A link pasted over the address of an open page does not load the page again.
  await other.evaluate(() => (location.hash = '#nom=vda-00015&language=latin'));
  await expect
    .poll(() => lastTold(other))
    .toMatchObject({ name: 'vda-00015', themes: [], kinds: [], languages: ['latin'] });
  expect(await get(other)).toEqual(await lastTold(other));

  await set(other, { name: undefined });
  await expect.poll(() => hashOf(other)).toBe('#language=latin');
  expect(await get(other)).toMatchObject({ name: undefined, languages: ['latin'] });
});

test('a filter chosen beside a card outlives it, and closing the second card after a shared link does not leave the first one behind', async ({ page, context }) => {
  test.slow();
  // In a page of its own, and softly, so that a fault here does not hide those below.
  await test.step('a filter chosen beside an open card outlives the card', async () => {
    const tab = await context.newPage();
    await open(tab);
    await set(tab, { themes: ['plant'] });
    await set(tab, { name: 'vda-00014' });
    await set(tab, { themes: ['plant', 'animal'], kinds: ['mountain'] });
    expect.soft(inAddress(tab)).toMatchObject(choice);

    await tab.goBack();

    const filters = { name: undefined, themes: ['plant', 'animal'], kinds: ['mountain'] };
    await soft.poll(() => lastTold(tab)).toMatchObject(filters);
    expect.soft(inAddress(tab)).toMatchObject(filters);
    await tab.close();
  });

  await test.step('closing the second card after a shared link does not leave the first one behind, and keeps a filter chosen beside it', async () => {
    await page.goto('/it/');
    await open(page, '#nom=vda-00014&theme=plant');
    await set(page, { name: 'vda-00015' });
    await set(page, { themes: ['plant', 'animal'] });

    await set(page, { name: undefined });
    const filters = { name: undefined, themes: ['plant', 'animal'] };
    await expect.poll(() => hashOf(page)).toBe('#theme=plant&theme=animal');
    expect(await get(page)).toMatchObject(filters);
    expect(await lastTold(page)).toMatchObject(filters);

    await page.goBack();
    await expect(page).toHaveURL('/it/');
  });
});

const back = (page: Page) => page.evaluate(() => history.back());
const forward = (page: Page) => page.evaluate(() => history.forward());
const expectCard = (page: Page, name: string | undefined, view: State['view']) =>
  expect.poll(() => lastTold(page)).toMatchObject({ name, view });

test('another name opens with its first explanation, and back and forward show each in the view that it had last', async ({ page }) => {
  await open(page);
  await set(page, { name: 'vda-00014' });
  await set(page, { explanation: 2 });
  await set(page, { view: 'cut' });
  await set(page, { name: 'vda-00015' });
  expect(await get(page)).toMatchObject({ explanation: 0, view: 'explanation' });
  await set(page, { view: 'related' });
  await set(page, { name: 'vda-00016', view: 'related' });
  await set(page, { view: 'explanation' });

  await back(page);
  await expectCard(page, 'vda-00015', 'related');
  await back(page);
  await expectCard(page, 'vda-00014', 'cut');
  await forward(page);
  await expectCard(page, 'vda-00015', 'related');
  await forward(page);
  await expectCard(page, 'vda-00016', 'explanation');
});

test('another group colours only when the one that did has no value left', async ({ page }) => {
  await open(page, '#theme=plant&kind=mountain');
  await set(page, { kinds: ['mountain', 'water'] });
  expect(await get(page)).toMatchObject({ colourBy: 'themes' });
  await set(page, { themes: [] });
  expect(await lastTold(page)).toMatchObject({ themes: [], colourBy: 'kinds' });
  expect(await page.evaluate(() => opened.told.length)).toBe(2);

  await set(page, { kinds: [] });
  expect(await get(page)).toMatchObject({ colourBy: 'kinds' });
  await set(page, { languages: ['latin'] });
  expect(await get(page)).toMatchObject({ colourBy: 'languages' });

  await page.evaluate(() => (location.hash = '#theme=animal'));
  await expect.poll(() => lastTold(page)).toMatchObject({ themes: ['animal'], colourBy: 'themes' });
});

test('the filter works on a device that refuses to store anything', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('refused', 'SecurityError');
      },
    });
  });
  await open(page, link);
  expect(await get(page)).toMatchObject({ ...choice, form: 'buttons' });

  await set(page, { form: 'sentence' });
  expect(await get(page)).toMatchObject({ form: 'sentence' });
});
