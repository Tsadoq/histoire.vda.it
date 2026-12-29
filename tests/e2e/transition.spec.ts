import { test, type Page } from '@playwright/test';
import fr from '../../src/texts/fr.json' with { type: 'json' };
import it from '../../src/texts/it.json' with { type: 'json' };
import { address, canvasOf, expect, expectMap, patience, pixelsOf, withoutTransitions } from '../component/map';

test.describe.configure({ timeout: 4 * patience });
test.use({ actionTimeout: patience, navigationTimeout: patience });

declare global {
  interface Window {
    /** The parts of the window that move or fade while this page replaces the one before. */
    change: Promise<string[]>;
    animationsOfChange: () => Animation[];
    /** Halts them all at one moment, reckoned from the length of the change. */
    haltChange: (moment: (length: number) => number) => void;
  }
}

/** Halts every change from one page to the next halfway, where a photo can show it. */
const haltHalfway = (page: Page) =>
  page.addInitScript(() => {
    const partOf = ({ effect }: Animation) => (effect as KeyframeEffect).pseudoElement ?? '';
    window.animationsOfChange = () => document.getAnimations().filter((animation) => partOf(animation).startsWith('::view-transition'));
    window.haltChange = (moment) => {
      const animations = window.animationsOfChange();
      const length = Math.max(...animations.map(({ effect }) => Number(effect!.getComputedTiming().endTime)));
      for (const animation of animations) {
        animation.pause();
        animation.currentTime = moment(length);
      }
    };
    window.change = new Promise((resolve) =>
      addEventListener('pagereveal', async ({ viewTransition }) => {
        // Rejected when the browser gives the animation up.
        await viewTransition?.ready.catch(() => {});
        // The movement starts fast: about half of it is done after a third of the time.
        window.haltChange((length) => length / 3);
        resolve(window.animationsOfChange().map(partOf));
      }),
    );
  });

/** Without a movement the change lasts only a few frames, in which something can still blink. */
const holdWithoutMovement = (page: Page) =>
  page.addInitScript(() =>
    addEventListener('pagereveal', async ({ viewTransition }) => {
      await window.change;
      if (viewTransition) document.documentElement.animate({ opacity: [1, 1] }, { pseudoElement: '::view-transition', duration: 1e6 });
    }),
  );

const partsInMotion = (page: Page) => page.evaluate(() => window.change);

/** Moves a halted change to its last moment, before the browser shows the page itself. */
const haltAtEnd = (page: Page) => page.evaluate(() => window.haltChange((length) => length - 1));

const endChange = (page: Page) =>
  page.evaluate(async () => {
    await window.change;
    for (const animation of window.animationsOfChange()) animation.finish();
    while (window.animationsOfChange().length) await new Promise(requestAnimationFrame);
  });

/** Leaves the still picture on the map's page: the map would take its place, and takes long to draw. */
const withoutMap = (page: Page) => page.route('**/data/heights.bin', () => {});

/**
 * `click` first scrolls to where the keyboard would bring the button, which the mouse of a visitor does not do.
 */
async function pressButton(page: Page, name: string) {
  await page.addStyleTag({ content: 'main a { scroll-margin: 0 !important }' });
  await page.getByRole('link', { name, exact: true }).click();
}

const openNames = async (page: Page) => {
  await pressButton(page, it.home.pages.names.button);
  await page.waitForURL(`**${address}`);
};

/** `goBack` alone can end too early, when the page to leave writes to the history while it still starts. */
async function goBackHome(page: Page) {
  await page.goBack();
  await page.waitForURL('**/it/');
}

const allPages = (page: Page, text = it.frame.allPages) => page.getByRole('link', { name: text, exact: true });

const only = (shown: string) =>
  `body * { visibility: hidden !important; transition: none !important } main ${shown} { visibility: visible !important }`;

const onlyValley = `
  ::view-transition-group(*) { visibility: hidden !important }
  ::view-transition-group(.valley) { visibility: visible !important }`;

/** What takes away everything but the valley. */
const bare = {
  // WebKit does not paint this picture again in time once it was hidden, so only the rest is hidden.
  home: ':is(header, footer), :is(header, footer) *, main :is(h1, h2, p, a, button, svg), main :is(a, button, svg) * { visibility: hidden !important }',
  picture: only('img'),
  map: only('canvas'),
  change: `::view-transition { background: #f5f5f7 } ${onlyValley}`,
  // On the way back this one fades, and WebKit does not paint the new one while the change is halted.
  lastOfOld: `::view-transition { background: #f5f5f7 } ${onlyValley}
    ::view-transition-old(.valley) { opacity: 1 !important }`,
  // Leaves the map as it is, however it is hidden.
  mapInChange: `
    body :not(canvas, :has(canvas)) { opacity: 0 !important }
    ::view-transition { background: #f5f5f7 }
    ::view-transition-old(*), ::view-transition-group(.valley) { visibility: hidden !important }`,
};

type Shown = keyof typeof bare;

/** The valley as it is painted in the window. */
async function measure(page: Page, shown: Shown) {
  const photo = await page.screenshot({ scale: 'css', style: bare[shown] });
  const { data, width, height } = await pixelsOf(`data:image/png;base64,${photo.toString('base64')}`);

  const columns: number[] = Array(width).fill(0);
  const rows: number[] = Array(height).fill(0);
  let shade = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const darker = 245 - data[(y * width + x) * 3]!;
      // The soft shadow around the valley is lighter.
      if (darker < 25) continue;
      columns[x]!++;
      rows[y]!++;
      shade += darker;
    }
  }
  const ends = (counts: number[]) => [counts.findIndex((count) => count > 2), counts.findLastIndex((count) => count > 2)] as const;
  const [left, right] = ends(columns);
  const [top, bottom] = ends(rows);
  const area = (right - left) * (bottom - top);
  return { left, right, top, bottom, width: right - left, height: bottom - top, shade: area && shade / area };
}

type Valley = Awaited<ReturnType<typeof measure>>;

/** WebKit paints a picture some time after it has loaded. */
async function valleyOf(page: Page, shown: Shown) {
  let valley: Valley | undefined;
  await expect(async () => {
    const before = valley;
    valley = await measure(page, shown);
    expect(valley.width, `width of the valley: ${shown}`).toBeGreaterThan(0);
    expect(valley).toEqual(before);
  }).toPass({ timeout: patience });
  return valley!;
}

const edges = ['left', 'right', 'top', 'bottom'] as const;

function expectBetween(halfway: Valley, start: Valley, end: Valley) {
  for (const edge of edges) {
    const [low, high] = [start[edge], end[edge]].sort((a, b) => a - b);
    // An edge that hardly moves can lie a little beside its way.
    expect(halfway[edge], `${edge} edge halfway`).toBeGreaterThan(low! - 5);
    expect(halfway[edge], `${edge} edge halfway`).toBeLessThan(high! + 5);
  }
  const [narrow, wide] = [start.width, end.width].sort((a, b) => a - b);
  expect(halfway.width, 'width halfway').toBeGreaterThan(narrow!);
  expect(halfway.width, 'width halfway').toBeLessThan(wide!);

  // One that is half faded has half the shade.
  expect(halfway.shade / start.shade, 'shade halfway, as a share of that before').toBeGreaterThan(0.75);
}

function expectNoLeap(last: Valley, end: Valley) {
  for (const edge of edges) {
    expect(Math.abs(last[edge] - end[edge]), `leap of the ${edge} edge at the very end`).toBeLessThan(8);
  }
}

/** The red pixels in the lower part of the window, where only the river is red. */
async function riverPixels(page: Page, below: number, style?: string) {
  const photo = await page.screenshot({ scale: 'css', style });
  const { data, width, height } = await pixelsOf(`data:image/png;base64,${photo.toString('base64')}`);
  let count = 0;
  for (let at = Math.ceil(below) * width * 3; at < width * height * 3; at += 3) {
    if (data[at]! - Math.max(data[at + 1]!, data[at + 2]!) > 60) count++;
  }
  return count;
}

const bottomOfButton = async (page: Page, { home } = it) => {
  const { y, height } = (await page.getByRole('link', { name: home.pages.names.button, exact: true }).boundingBox())!;
  return y + height + 5;
};

test('the valley of the home page grows into the page that opens', async ({ page }) => {
  await withoutMap(page);
  await haltHalfway(page);
  await page.goto('/it/');
  const start = await valleyOf(page, 'home');

  await openNames(page);
  expect(await partsInMotion(page), 'parts in motion').not.toEqual([]);
  const halfway = await valleyOf(page, 'change');
  await haltAtEnd(page);
  const last = await valleyOf(page, 'change');
  await endChange(page);
  const end = await valleyOf(page, 'picture');

  expectBetween(halfway, start, end);
  expectNoLeap(last, end);
});

for (const from of ['picture', 'map', 'map after a move'] as const) {
  test(`the valley shrinks back on return from the ${from}`, async ({ page }) => {
    const shown = from === 'picture' ? 'picture' : 'map';
    if (shown === 'picture') await withoutMap(page);
    await haltHalfway(page);
    await page.goto('/it/');
    await openNames(page);
    await endChange(page);
    if (shown === 'map') await expectMap(page);
    const start = await valleyOf(page, shown);
    if (from === 'map after a move') {
      await page.getByRole('button', { name: it.names.map.closer }).click();
      await expect.poll(async () => (await measure(page, 'map')).height, 'height of the valley').toBeGreaterThan(start.height + 20);
    }

    await goBackHome(page);
    expect(await partsInMotion(page), 'parts in motion').not.toEqual([]);
    const halfway = await valleyOf(page, 'change');
    await haltAtEnd(page);
    const last = await valleyOf(page, 'lastOfOld');
    await endChange(page);
    const end = await valleyOf(page, 'home');

    expectBetween(halfway, start, end);
    expectNoLeap(last, end);
  });
}

test('no valley flashes on the way from a later scene to the map and back', async ({ page }) => {
  await withoutMap(page);
  await haltHalfway(page);
  await page.goto('/it/');
  await openNames(page);
  await endChange(page);
  const names = await valleyOf(page, 'picture');
  await goBackHome(page);
  await endChange(page);
  await page.evaluate(() => scrollTo({ top: 4.3 * innerHeight, behavior: 'instant' }));
  await expect(page.locator('.scene.names img')).toBeHidden();
  const widthInChange = async () => (await measure(page, 'change')).width;

  await page.goForward();
  await page.waitForURL(`**${address}`);
  expect(await partsInMotion(page), 'parts in motion').not.toEqual([]);
  await page.evaluate(() => window.haltChange(() => 0));
  await expect.poll(widthInChange, 'width of the valley at the very start').toBe(0);
  await endChange(page);
  // The change shows only what was painted before.
  await valleyOf(page, 'picture');

  await goBackHome(page);
  expect(await partsInMotion(page), 'parts in motion on return').not.toEqual([]);
  await page.evaluate(() => window.haltChange(() => 0));
  expectNoLeap(await valleyOf(page, 'change'), names);
  await haltAtEnd(page);
  await expect.poll(widthInChange, 'width of the valley at the very end').toBe(0);
});

test('the valley of a dark scene is painted, also after the way back from the map', async ({ page, browserName }) => {
  test.skip(browserName !== 'webkit', 'only WebKit leaves pictures out, and Chromium does not always film');
  test.skip(process.platform !== 'darwin', 'on Linux WebKit leaves none out, so the test would prove nothing');
  await withoutMap(page);
  await page.goto('/it/');
  // A screenshot makes WebKit paint what it had left out, so the page is filmed instead.
  const frames: Buffer[] = [];
  await page.screencast.start({ size: page.viewportSize()!, onFrame: ({ data }) => void frames.push(data) });
  await page.evaluate(() => {
    const journey = document.querySelector<HTMLElement>('.journey')!;
    const valueOf = (element: Element, name: string) => Number(getComputedStyle(element).getPropertyValue(name));
    const share = valueOf(document.querySelector('.scene.legends')!, '--place') / valueOf(journey, '--distances');
    const { top, height } = journey.getBoundingClientRect();
    scrollTo({ top: scrollY + top + share * (height - innerHeight), behavior: 'instant' });
  });
  const box = (await page.locator('.scene.legends img').boundingBox())!;
  let step = 1;
  const shareOfValley = async () => {
    frames.length = 0;
    await page.evaluate((top) => scrollBy({ top, behavior: 'instant' }), (step = -step));
    await page.waitForTimeout(200);
    const frame = frames.at(-1);
    if (!frame) return 0;
    const { data, width } = await pixelsOf(`data:image/jpeg;base64,${frame.toString('base64')}`);
    let count = 0;
    let lit = 0;
    for (let y = Math.ceil(box.y + 0.4 * box.height); y < box.y + 0.6 * box.height; y++) {
      for (let x = Math.ceil(box.x + 0.3 * box.width); x < box.x + 0.7 * box.width; x++) {
        count++;
        const red = data[(y * width + x) * 3]!;
        // The dark ground has 22, the light one of the first scene 245.
        if (red > 32 && red < 200) lit++;
      }
    }
    return lit / count;
  };
  await expect.poll(shareOfValley, 'share of the middle that the valley fills').toBeGreaterThan(0.5);

  // A real click would first scroll to the link.
  await page.getByRole('link', { name: it.home.pages.names.button, exact: true }).dispatchEvent('click');
  await page.waitForURL(`**${address}`);
  await goBackHome(page);
  await page.waitForFunction(() => !document.documentElement.matches(':active-view-transition'));
  await expect.poll(shareOfValley, 'share of the middle that the valley fills on return').toBeGreaterThan(0.5);
  await page.screencast.stop();
});

for (const [form, selector] of [
  ['buttons', 'main .filter-bar'],
  ['sentence', 'main .sentence-area'],
] as const) {
  test(`the filter as ${form}, which the moving valley would cover, comes at the end of the change`, async ({ page }) => {
    await withoutMap(page);
    await haltHalfway(page);
    await page.addInitScript((form) => localStorage.setItem('filter-form', form), form);
    await page.goto('/it/');
    await openNames(page);
    expect(await partsInMotion(page), 'parts in motion').not.toEqual([]);
    const filter = page.locator(selector);
    await expect(filter).toHaveCSS('opacity', '0');
    await endChange(page);
    await expect(filter).toHaveCSS('opacity', '1');
  });
}

test('a map that is drawn while the page opens waits for the end of the change', async ({ page }) => {
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/data/heights.bin', async (route) => {
    await released;
    await route.continue();
  });
  // Otherwise a map that shows too early would still have an opacity of 0 at first.
  await withoutTransitions(page);
  await haltHalfway(page);
  await page.goto('/it/');
  await openNames(page);
  expect(await partsInMotion(page), 'parts in motion').not.toEqual([]);

  release();
  await expect(canvasOf(page)).toHaveClass(/drawn/);
  await haltAtEnd(page);
  // WebKit may still paint the page as it was before the photo.
  await expect.poll(async () => (await measure(page, 'mapInChange')).width, 'width of the map during the change').toBe(0);
  await endChange(page);
  await expectMap(page);
});

test('the river drawn on the home page is gone while the valley moves', async ({ page }) => {
  // The picture that arrives, which WebKit may paint at any time, can have a river of its own.
  const leaving = '::view-transition-new(.valley) { visibility: hidden !important }';
  await withoutMap(page);
  await haltHalfway(page);
  await page.goto('/it/');
  const below = await bottomOfButton(page);
  await expect.poll(() => riverPixels(page, below), 'red pixels on the home page').toBeGreaterThan(300);

  await openNames(page);
  expect(await partsInMotion(page), 'parts in motion').not.toEqual([]);
  expect(await riverPixels(page, below, leaving), 'red pixels halfway when the page opens').toBe(0);
  await endChange(page);
  await valleyOf(page, 'picture');

  await goBackHome(page);
  expect(await partsInMotion(page), 'parts in motion').not.toEqual([]);
  const withoutDrawing = await riverPixels(page, below, `${leaving} .drawing { visibility: hidden !important }`);
  expect(withoutDrawing, 'red pixels in the picture').toBeGreaterThan(300);
  expect(await riverPixels(page, below, leaving), 'red pixels halfway on return').toBe(withoutDrawing);
});

const leaveHomeAt160 = async (page: Page, home = '/it/') => {
  await withoutMap(page);
  await page.goto(home);
  await page.evaluate(() => scrollTo({ top: 160, behavior: 'instant' }));
  await openNames(page);
};

async function expectHomeAt160(page: Page) {
  await page.waitForURL(/\/it\/([?#].*)?$/);
  await expect
    .poll(async () => Math.abs((await page.evaluate(() => scrollY)) - 160), {
      message: 'distance from the former place',
      timeout: 5_000,
    })
    .toBeLessThanOrEqual(2);
}

test('the back button leads back to the same place of the home page', async ({ page }) => {
  await leaveHomeAt160(page);
  await page.goBack();
  await expectHomeAt160(page);
});

test('"All pages" leads back past the open cards to the same place of the home page, and forward to them again', async ({ page }) => {
  const card = (name: string) => page.getByRole('main').getByRole('region', { name, exact: true });
  /** Through the search, which makes a step in the history as every way to a card does. */
  const openCard = async (name: string) => {
    await page.getByRole('combobox', { name: it.names.search.label, exact: true }).fill(name);
    await page.getByRole('option').filter({ has: page.getByText(name, { exact: true }) }).first().click();
    await expect(card(name)).toBeVisible();
  };

  await leaveHomeAt160(page);
  await openCard('Courmayeur');
  await openCard('Cogne');
  await page.goBack();
  await expect(card('Courmayeur')).toBeVisible();
  await page.goForward();
  await expect(card('Cogne')).toBeVisible();

  await allPages(page).click();
  await expectHomeAt160(page);

  // One step at a time: first the page as it opened, then its cards.
  await page.goForward();
  await page.waitForURL(`**${address}`);
  await expect(page.locator('astro-island[ssr]')).toHaveCount(0);
  await expect(page.getByRole('main').getByRole('region')).toHaveCount(0);
  await page.goForward();
  await expect(card('Courmayeur')).toBeVisible();
  await page.goForward();
  await expect(card('Cogne')).toBeVisible();
});

for (const home of ['/it/#names', '/it/?from=mail']) {
  test(`"All pages" leads back also to a home page opened as ${home}`, async ({ page }) => {
    await leaveHomeAt160(page, home);
    await allPages(page).click();
    await page.waitForURL(`**${home}`);
    // Back, not on to a second home page.
    await expect.poll(() => page.evaluate(() => navigation.currentEntry!.index), { message: 'place in the history' }).toBe(0);
    expect(await page.evaluate(() => navigation.entries().length), 'pages in the history').toBe(2);
    // A browser that loads the page anew can go to the part after `#` again, also with its own back button.
    if (!home.includes('#')) await expectHomeAt160(page);
  });
}

test('"All pages" leads to the last home page before this one, not to an older or a later one', async ({ page }) => {
  await page.goto('/it/');
  await page.goto('/it/credits/');
  await leaveHomeAt160(page);
  await page.goto('/it/');
  await page.goBack();
  await page.waitForURL(`**${address}`);

  await allPages(page).click();
  await expectHomeAt160(page);
});

test('"All pages" with Ctrl or Cmd leaves the page where it is', async ({ page, context }) => {
  await leaveHomeAt160(page);
  const opened = context.waitForEvent('page');
  await allPages(page).click({ modifiers: ['ControlOrMeta'] });
  const tab = await opened;
  await tab.waitForURL('**/it/');
  await expect(page).toHaveURL(address);
});

test('"All pages" leads to the home page also in a browser without the history of entries', async ({ page }) => {
  await page.addInitScript(() => void Reflect.deleteProperty(window, 'navigation'));
  const errors: Error[] = [];
  page.on('pageerror', (error) => errors.push(error));
  await leaveHomeAt160(page);
  expect(await page.evaluate(() => 'navigation' in window)).toBe(false);

  await allPages(page).click();
  await page.waitForURL('**/it/');
  expect(errors).toEqual([]);
});

test('"All pages" leads to the home page also when the visitor did not come from there', async ({ page }) => {
  await withoutMap(page);
  await page.goto('/it/credits/');
  await page.goto(address);
  await allPages(page).click();
  await page.waitForURL('**/it/');

  await openNames(page);
  await page.getByRole('link', { name: 'Français', exact: true }).click();
  await page.waitForURL('**/fr/noms-et-origines/');
  await allPages(page, fr.frame.allPages).click();
  await page.waitForURL('**/fr/');
});

test('nothing moves when the visitor changes the language of the map', async ({ page }) => {
  await withoutMap(page);
  await haltHalfway(page);
  await page.goto(address);

  await page.getByRole('link', { name: 'Français', exact: true }).click();
  await page.waitForURL('**/fr/noms-et-origines/');
  expect(await partsInMotion(page), 'parts in motion').toEqual([]);

  await allPages(page, fr.frame.allPages).click();
  await page.waitForURL('**/fr/');
  expect(await partsInMotion(page), 'parts in motion on the way to the home page').not.toEqual([]);
});

test('nothing moves when the visitor changes the language of the home page', async ({ page, browserName }) => {
  await haltHalfway(page);
  await holdWithoutMovement(page);
  await page.goto('/it/');
  await page.getByRole('link', { name: 'Français', exact: true }).click();
  await page.waitForURL('**/fr/');
  expect(await partsInMotion(page), 'parts in motion').toEqual([]);
  // WebKit does not paint a part that only the new page has while the change is held; in a film of it nothing blinks.
  if (browserName === 'chromium') {
    const below = await bottomOfButton(page, fr);
    await expect.poll(() => riverPixels(page, below), 'red pixels in the first frame').toBeGreaterThan(300);
  }
  await endChange(page);

  await goBackHome(page);
  expect(await partsInMotion(page), 'parts in motion on return').toEqual([]);
});

test('the valley of a later scene stays as it is when the visitor changes the language', async ({ page }) => {
  const first = page.locator('.scene.names img');
  const isSeen = (image: Element) => image.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  await haltHalfway(page);
  await holdWithoutMovement(page);
  await page.goto('/it/');
  await page.evaluate(() => scrollTo({ top: 4.3 * innerHeight, behavior: 'instant' }));
  await expect.poll(() => first.evaluate(isSeen), 'valley of the first scene seen').toBe(false);

  await first.evaluate((image) =>
    addEventListener('pageswap', () => {
      sessionStorage.seen = image.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    }),
  );
  // A real click would first scroll to the link.
  await page.getByRole('link', { name: 'Français', exact: true }).dispatchEvent('click');
  await page.waitForURL('**/fr/');
  expect(await page.evaluate(() => sessionStorage.seen), 'valley of the first scene seen on leaving').toBe('false');
  await partsInMotion(page);
  await endChange(page);

  await goBackHome(page);
  await partsInMotion(page);
  expect(await page.evaluate(() => document.documentElement.matches(':active-view-transition')), 'change under way').toBe(true);
  await expect.poll(() => first.evaluate(isSeen), 'valley of the first scene seen on return').toBe(false);
});

test('nothing moves between the pages for who wants less motion', async ({ page }) => {
  await withoutMap(page);
  await haltHalfway(page);
  await page.goto('/it/');
  await openNames(page);
  expect(await partsInMotion(page), 'parts in motion without the setting').not.toEqual([]);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/it/');
  await openNames(page);
  expect(await partsInMotion(page), 'parts in motion when the page opens').toEqual([]);
  await goBackHome(page);
  expect(await partsInMotion(page), 'parts in motion on return').toEqual([]);
});

test('the forward button leads on to a home page opened later', async ({ page }) => {
  await leaveHomeAt160(page);
  await page.goto('/it/');
  await page.goBack();
  await page.waitForURL(`**${address}`);

  // Without it, Chromium lets no page stand in the way of its buttons.
  await page.getByRole('main').click();
  await page.goForward();
  await page.waitForURL('**/it/');
  expect(await page.evaluate(() => navigation.currentEntry!.index), 'place in the history').toBe(2);
});
