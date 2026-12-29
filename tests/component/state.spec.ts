import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { fromAddress, type openState, type State } from '../../src/names/state';

test.skip(({ viewport }) => viewport!.width < 500, 'the state is the same at every size');

const source = new URL('../../src/names/state.ts', import.meta.url);

// The newest dataset may have dropped a name that a test opens.
const names = {
  id: Array.from({ length: 52 }, (_, row) => `vda-${String(row + 1).padStart(5, '0')}`),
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
const openEach = (page: Page, ids: string[]) =>
  page.evaluate((ids) => ids.forEach((name) => opened.state.set({ name })), ids);
const get = (page: Page) => page.evaluate(() => opened.state.get());
const lastTold = (page: Page) => page.evaluate(() => opened.told.at(-1));

const hashOf = (page: Page) => new URL(page.url()).hash;
/** What the address says, whatever the order of its parts. */
const inAddress = (page: Page) => fromAddress(hashOf(page), names);

const choice = { themes: ['plant', 'animal'], kinds: ['mountain'], name: 'vda-00014' };
const link = '#nom=vda-00014&theme=plant&theme=animal&kind=mountain';

test('a link shows the same in another tab and in one that is open', async ({ page, context }) => {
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
});

test('a filter chosen beside an open card outlives the card', async ({ page }) => {
  await open(page);
  await set(page, { themes: ['plant'] });
  await set(page, { name: 'vda-00014' });
  await set(page, { themes: ['plant', 'animal'], kinds: ['mountain'] });
  expect(inAddress(page)).toMatchObject(choice);

  await page.goBack();

  const filters = { name: undefined, themes: ['plant', 'animal'], kinds: ['mountain'] };
  await expect.poll(() => lastTold(page)).toMatchObject(filters);
  expect(inAddress(page)).toMatchObject(filters);
});

test('a filter without an open card is no step in the history', async ({ page }) => {
  const steps = () => page.evaluate(() => history.length);
  await open(page);
  const before = await steps();

  await set(page, { themes: ['plant'] });
  await set(page, { themes: ['plant'], languages: ['latin'] });

  expect(inAddress(page)).toMatchObject({ themes: ['plant'], languages: ['latin'] });
  expect(await steps()).toBe(before);
});

test('the back button after a pasted link brings the earlier filters back', async ({ page }) => {
  await open(page);
  const earlier = { name: undefined, themes: ['plant'], kinds: ['mountain'], languages: ['latin'] };
  await set(page, earlier);
  await page.evaluate(() => (location.hash = '#nom=vda-00015&theme=animal'));
  await expect.poll(() => lastTold(page)).toMatchObject({ name: 'vda-00015', themes: ['animal'], kinds: [] });

  await page.goBack();

  await expect.poll(() => lastTold(page)).toMatchObject(earlier);
  expect(inAddress(page)).toMatchObject(earlier);
});

test('another name starts with its first explanation, unless a view is chosen with it', async ({ page }) => {
  await open(page);
  await set(page, { name: 'vda-00014' });
  await set(page, { explanation: 1, view: 'cut' });
  await set(page, { name: 'vda-00014', themes: ['plant'] });
  expect(await get(page)).toMatchObject({ explanation: 1, view: 'cut' });

  await set(page, { name: 'vda-00015' });
  expect(await get(page)).toMatchObject({ name: 'vda-00015', explanation: 0, view: 'explanation' });

  await set(page, { explanation: 1 });
  await set(page, { name: 'vda-00014', view: 'related' });
  expect(await get(page)).toMatchObject({ name: 'vda-00014', explanation: 0, view: 'related' });
});

const back = (page: Page) => page.evaluate(() => history.back());
const forward = (page: Page) => page.evaluate(() => history.forward());
const expectCard = (page: Page, name: string | undefined, view: State['view']) =>
  expect.poll(() => lastTold(page)).toMatchObject({ name, view });

test('back and forward show each name in the view that it had last', async ({ page }) => {
  await open(page);
  await set(page, { name: 'vda-00014' });
  await set(page, { view: 'cut' });
  await set(page, { name: 'vda-00015' });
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

test('a view adds no step and no word to the address, and a filter chosen beside it leaves it', async ({ page }) => {
  await open(page);
  await set(page, { name: 'vda-00014' });
  const [address, steps] = [page.url(), await page.evaluate(() => history.length)];
  await set(page, { view: 'related' });
  expect(page.url()).toBe(address);
  expect(await page.evaluate(() => history.length)).toBe(steps);

  await set(page, { themes: ['plant'] });
  await set(page, { name: 'vda-00015' });
  await back(page);
  await expectCard(page, 'vda-00014', 'related');
});

test('a reload keeps the view, and the same address in another tab opens the explanation', async ({ page, context }) => {
  await open(page, '#nom=vda-00014');
  await set(page, { view: 'related' });
  await page.reload();
  await start(page);
  expect(await get(page)).toMatchObject({ name: 'vda-00014', view: 'related' });

  const other = await context.newPage();
  await open(other, hashOf(page));
  expect(await get(other)).toMatchObject({ name: 'vda-00014', view: 'explanation' });

  // Also the same name by a link in this tab.
  await page.evaluate(() => (location.hash = '#nom=vda-00014&theme=plant'));
  await expect.poll(() => lastTold(page)).toMatchObject({ themes: ['plant'], view: 'explanation' });
  await back(page);
  await expectCard(page, 'vda-00014', 'related');
});

test('after closing, forward shows the cards again in their views', async ({ page }) => {
  await open(page);
  await set(page, { name: 'vda-00014', view: 'related' });
  await set(page, { name: 'vda-00015' });
  await set(page, { view: 'cut' });

  await set(page, { name: undefined });
  await expect.poll(() => hashOf(page)).toBe('');
  await forward(page);
  await expectCard(page, 'vda-00014', 'related');
  await forward(page);
  await expectCard(page, 'vda-00015', 'cut');
});

test('a step with a view that the page does not know shows the explanation', async ({ page }) => {
  await open(page, '#nom=vda-00014');
  for (const view of ['stories', undefined]) {
    await set(page, { view: 'related' });
    await page.evaluate((view) => history.replaceState({ ...history.state, view }, ''), view);
    await page.reload();
    await start(page);
    expect(await get(page)).toMatchObject({ name: 'vda-00014', view: 'explanation' });
  }
});

test('after two cards and closing, the back button leaves the page', async ({ page }) => {
  await page.goto('/it/');
  await open(page);
  await set(page, { name: 'vda-00014' });
  await set(page, { name: 'vda-00015' });

  await set(page, { name: undefined });
  await expect.poll(() => hashOf(page)).toBe('');
  expect(await get(page)).toMatchObject({ name: undefined });

  await page.goBack();
  await expect(page).toHaveURL('/it/');
});

test('closing the card of a shared link takes the name out of the address without a step', async ({ page }) => {
  await page.goto('/it/');
  await open(page, '#nom=vda-00014&theme=plant');

  await set(page, { name: undefined });
  await expect.poll(() => hashOf(page)).toBe('#theme=plant');
  expect(await get(page)).toMatchObject({ name: undefined, themes: ['plant'] });

  await page.goBack();
  await expect(page).toHaveURL('/it/');
});

test('closing the second card after a shared link does not leave the first one behind', async ({ page }) => {
  await page.goto('/it/');
  await open(page, '#nom=vda-00014&theme=plant');
  await set(page, { name: 'vda-00015' });

  await set(page, { name: undefined });
  await expect.poll(() => hashOf(page)).toBe('#theme=plant');
  expect(await get(page)).toMatchObject({ name: undefined, themes: ['plant'] });

  await page.goBack();
  await expect(page).toHaveURL('/it/');
});

test('closing the card of a pasted link does not go back to what was there before the link', async ({ page }) => {
  await open(page);
  await set(page, { themes: ['plant'] });
  await page.evaluate(() => (location.hash = '#nom=vda-00015&theme=animal'));
  await expect.poll(() => lastTold(page)).toMatchObject({ name: 'vda-00015' });

  await set(page, { name: undefined });
  await expect.poll(() => hashOf(page)).toBe('#theme=animal');
  expect(await get(page)).toMatchObject({ name: undefined, themes: ['animal'] });

  await page.goBack();
  await expect.poll(() => lastTold(page)).toMatchObject({ name: undefined, themes: ['plant'] });
  expect(hashOf(page)).toBe('#theme=plant');
});

test('a card that was open during a reload closes without a step', async ({ page }) => {
  await page.goto('/it/');
  await open(page);
  await set(page, { name: 'vda-00014' });
  await page.reload();
  await start(page);

  await set(page, { name: undefined });
  await expect.poll(() => hashOf(page)).toBe('');

  await page.goBack();
  await expect(page).toHaveURL('/it/');
});

test('a filter chosen beside an open card is still there after closing it', async ({ page }) => {
  await open(page);
  await set(page, { themes: ['plant'] });
  await set(page, { name: 'vda-00014' });
  await set(page, { themes: ['plant', 'animal'], kinds: ['mountain'] });

  await set(page, { name: undefined });

  const filters = { name: undefined, themes: ['plant', 'animal'], kinds: ['mountain'] };
  await expect.poll(() => inAddress(page)).toMatchObject(filters);
  expect(await get(page)).toMatchObject(filters);
  expect(await lastTold(page)).toMatchObject(filters);
});

test('a card closes at once, and the last of several quick choices counts', async ({ page }) => {
  await page.clock.install();
  await page.goto('/it/');
  await open(page);

  const closed = await page.evaluate(() => {
    const { state, told } = opened;
    state.set({ name: 'vda-00014' });
    state.set({ name: undefined });
    const closed = { state: state.get(), told: told.at(-1) };
    for (const name of ['vda-00015', undefined, 'vda-00016']) state.set({ name });
    return closed;
  });
  expect(closed.state).toMatchObject({ name: undefined });
  expect(closed.told).toEqual(closed.state);

  // A step back in the history ends later than the call that asks for it, and only then does the address follow.
  await expect.poll(() => hashOf(page)).toBe('#nom=vda-00016');
  // Nothing more happens once it has.
  await page.clock.runFor(5000);
  expect(await get(page)).toMatchObject({ name: 'vda-00016' });
  expect(await lastTold(page)).toMatchObject({ name: 'vda-00016' });

  await page.goBack();
  await expect.poll(() => lastTold(page)).toMatchObject({ name: undefined });
  expect(hashOf(page)).toBe('');
  // The earlier cards have left no step behind.
  await page.goBack();
  await expect(page).toHaveURL('/it/');
});

test('an earlier card closes after a reload, however many names were opened', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'it keeps 100 steps and refuses so many in a short time');
  await open(page);
  await openEach(page, names.id.slice(0, 52));
  // Chromium keeps 50 steps, so the one without a name has gone.
  expect(await page.evaluate(() => history.length)).toBe(50);
  await page.evaluate(() => history.go(-4));
  await expect.poll(() => get(page)).toMatchObject({ name: names.id[47] });
  await page.reload();
  await start(page);

  await set(page, { name: undefined });
  await expect.poll(() => hashOf(page)).toBe('');
  await set(page, { themes: ['plant'] });
  expect(hashOf(page)).toBe('#theme=plant');
});

test('names and filters still change when the browser refuses more steps', async ({ page }) => {
  await open(page);
  // WebKit takes 100 in 10 seconds.
  await page.evaluate(() => {
    for (let time = 1; time <= 120; time++) opened.state.set({ themes: time % 2 ? ['plant'] : [] });
    opened.state.set({ name: 'vda-00014', themes: ['animal'] });
  });

  expect(await lastTold(page)).toMatchObject({ name: 'vda-00014', themes: ['animal'] });
  await set(page, { name: undefined });
  expect(await lastTold(page)).toMatchObject({ name: undefined, themes: ['animal'] });
});

test('a listener that was ended hears of no further change', async ({ page }) => {
  await open(page);
  const heard = await page.evaluate(() => {
    const heard: string[][] = [];
    const end = opened.state.subscribe(({ themes }) => heard.push(themes));
    opened.state.set({ themes: ['plant'] });
    end();
    opened.state.set({ themes: ['animal'] });
    return heard;
  });
  expect(heard).toEqual([['plant']]);
});

test('only the open name and the filters stand in the address', async ({ page }) => {
  await open(page);
  await set(page, choice);
  const address = page.url();
  const rest = { colourBy: 'kinds', explanation: 1, view: 'related', panel: 'filter', form: 'sentence' } as const;
  await set(page, rest);

  expect(await get(page)).toMatchObject({ ...choice, ...rest });
  expect(page.url()).toBe(address);
});

test('without a name and a filter, only the part from # on leaves the address', async ({ page }) => {
  await open(page, '?from=mail#theme=plant');

  await set(page, { themes: [] });

  await expect(page).toHaveURL('/it/credits/?from=mail');
});

for (const [address, group] of [
  ['#language=latin', 'languages'],
  ['#theme=plant&kind=mountain&kind=water', 'themes'],
  ['#kind=mountain&language=latin', 'kinds'],
  ['#kind=mountain&language=latin&language=not_known', 'languages'],
] as const) {
  test(`the address ${address} opens coloured by the ${group}, and stays as it is`, async ({ page }) => {
    await page.goto('/it/');
    await open(page, address);
    expect(await get(page)).toMatchObject({ colourBy: group });
    expect(hashOf(page)).toBe(address);

    await page.goBack();
    await expect(page).toHaveURL('/it/');
  });
}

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

test('a group chosen by hand colours while it has a value, and without one until the filter changes', async ({ page }) => {
  await open(page, '#theme=plant&kind=mountain');
  await set(page, { colourBy: 'kinds' });
  await set(page, { themes: ['plant', 'animal'] });
  await set(page, { kinds: ['mountain', 'water'] });
  expect(await get(page)).toMatchObject({ colourBy: 'kinds' });

  await set(page, { colourBy: 'languages' });
  await set(page, { panel: 'filter' });
  await set(page, { name: 'vda-00014' });
  expect(await get(page)).toMatchObject({ colourBy: 'languages' });
  await set(page, { languages: ['latin'] });
  expect(await get(page)).toMatchObject({ colourBy: 'languages' });

  await set(page, { languages: [] });
  await set(page, { colourBy: 'languages' });
  await set(page, { themes: ['plant'] });
  expect(await get(page)).toMatchObject({ colourBy: 'kinds' });
});

test('the device remembers the form of the filter', async ({ page, context }) => {
  const other = await context.newPage();
  await open(other);
  await open(page);
  await set(page, { form: 'sentence' });
  // A tab that still shows the buttons has not chosen them.
  await set(other, { themes: ['plant'] });

  await page.reload();
  await start(page);
  expect(await get(page)).toMatchObject({ form: 'sentence' });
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
