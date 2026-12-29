import { test, type Page } from '@playwright/test';
import it from '../../src/texts/it.json' with { type: 'json' };
import { address, comeCloser, expect, expectMap, expectPicture, patience, withoutNames } from '../component/map';

test.describe.configure({ timeout: 12 * patience });
test.use({
  actionTimeout: patience,
  // Chromium keeps a page that the visitor leaves only in its full build, and Playwright turns that off.
  channel: ({ browserName }, use) => use(browserName === 'chromium' ? 'chromium' : undefined),
  launchOptions: async ({ launchOptions }, use) =>
    use({ ...launchOptions, ignoreDefaultArgs: ['--disable-back-forward-cache'] }),
});

/** Kept in the storage of the tab, where it outlives the pages. */
interface Count {
  /** The WebGL contexts not lost, in the open page and in each that the browser keeps. */
  alive: Record<string, number>;
  /** The most of them at one time, in all pages together. */
  most: number;
  /** For each time the page of the map showed, whether the browser had kept it. */
  shows: boolean[];
}

const countContexts = (page: Page) =>
  page.addInitScript(() => {
    const id = String(performance.timeOrigin);
    const contexts = new Set<WebGL2RenderingContext>();
    const count = (edit?: (count: Count) => void) => {
      const all: Count = JSON.parse(sessionStorage.getItem('contexts') ?? '{ "alive": {}, "most": 0, "shows": [] }');
      all.alive[id] = [...contexts].filter((gl) => !gl.isContextLost()).length;
      edit?.(all);
      all.most = Math.max(all.most, Object.values(all.alive).reduce((sum, some) => sum + some, 0));
      sessionStorage.setItem('contexts', JSON.stringify(all));
    };

    const { getContext } = HTMLCanvasElement.prototype;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: unknown[]) {
      const context = (getContext as (...args: unknown[]) => RenderingContext | null).apply(this, args);
      if (context instanceof WebGL2RenderingContext && !contexts.has(context)) {
        contexts.add(context);
        const extension = Object.getPrototypeOf(context.getExtension('WEBGL_lose_context')) as WEBGL_lose_context;
        const { loseContext } = extension;
        extension.loseContext = function () {
          loseContext.call(this);
          count();
        };
        count();
      }
      return context;
    } as typeof getContext;
    addEventListener('webglcontextrestored', () => count(), true);

    const isMap = () => !!document.querySelector('canvas.map');
    addEventListener('pageshow', ({ persisted }) => count(({ shows }) => isMap() && shows.push(persisted)));
    addEventListener('pagehide', ({ persisted }) =>
      count(({ alive }) => {
        if (!persisted) delete alive[id];
      }),
    );
  });

const countOf = (page: Page) =>
  page.evaluate(() => {
    const { alive, most, shows }: Count = JSON.parse(sessionStorage.getItem('contexts')!);
    return { alive: Object.values(alive).reduce((sum, some) => sum + some, 0), most, shows };
  });

test('ten trips from the home page to the map leave no second map in memory', async ({ page, browserName }) => {
  await countContexts(page);
  await withoutNames(page);
  await page.goto('/it/');

  for (let round = 1; round <= 5; round++) {
    await page.locator(`main a[href="${address}"]`).first().dispatchEvent('click');
    await page.waitForURL(`**${address}`);
    await expectMap(page);
    const photo = await comeCloser(page);

    await page.goto('/it/');
    expect((await countOf(page)).alive, 'contexts alive on the home page').toBe(0);

    // A page that the browser has kept does not load again, so there is no `load` to wait for.
    await page.goBack({ waitUntil: 'commit' });
    await expectMap(page);
    const { shows } = await countOf(page);
    if (browserName === 'chromium') expect(shows, 'whether the browser kept the page').toEqual(Array(round).fill([false, true]).flat());
    if (shows.at(-1)) await expectPicture(page, photo);
    else await comeCloser(page);
    expect((await countOf(page)).alive, 'contexts alive with the map').toBe(1);

    await page.goto('/it/');
  }

  expect((await countOf(page)).most, 'contexts alive at one time').toBe(1);
});

test('a kept page frees the map when it is left, and shows it again on return', async ({ page, browserName }) => {
  test.skip(browserName === 'chromium', 'keeps the page by itself in the test above');
  await countContexts(page);
  await withoutNames(page);
  await page.goto(address);
  await expectMap(page);
  const photo = await comeCloser(page);
  // The tests' WebKit loads a page anew where Safari has kept it.
  const send = (type: 'pagehide' | 'pageshow') =>
    page.evaluate((type) => void dispatchEvent(new PageTransitionEvent(type, { persisted: true })), type);

  for (let trip = 1; trip <= 10; trip++) {
    await send('pagehide');
    expect((await countOf(page)).alive, 'contexts alive after leaving').toBe(0);

    await send('pageshow');
    // Until then the old picture can still be there; a new context begins with an empty one.
    await expect.poll(async () => (await countOf(page)).alive, 'contexts alive after the return').toBe(1);
    await expectPicture(page, photo);
    expect((await countOf(page)).most, 'contexts alive at one time').toBe(1);
  }
  await expect(page.getByText(it.names.map.notAvailable, { exact: true })).not.toBeVisible();
});
