import { test, type Page } from '@playwright/test';
import it from '../../src/texts/it.json' with { type: 'json' };
import { address, comeCloser, expect, expectMap, expectPicture, patience, withoutNames } from '../component/map';

test.describe.configure({ timeout: 6 * patience });
test.use({ actionTimeout: patience });

declare global {
  interface Window {
    /** The WebGL contexts of the page that are not lost: a phone has room for few. */
    contextsAlive: () => number;
  }
}

const countContexts = (page: Page) =>
  page.addInitScript(() => {
    const contexts = new Set<WebGL2RenderingContext>();
    const { getContext } = HTMLCanvasElement.prototype;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: unknown[]) {
      const context = (getContext as (...args: unknown[]) => RenderingContext | null).apply(this, args);
      if (context instanceof WebGL2RenderingContext) contexts.add(context);
      return context;
    } as typeof getContext;
    window.contextsAlive = () => [...contexts].filter((gl) => !gl.isContextLost()).length;
  });

test('a page that the phone keeps frees the map when it is left, and shows it again on return', { tag: '@phone' }, async ({ page }) => {
  await countContexts(page);
  await withoutNames(page);
  await page.goto(address);
  await expectMap(page);
  const photo = await comeCloser(page);
  const alive = () => page.evaluate(() => window.contextsAlive());
  // The tests' WebKit loads a page anew where Safari has kept it.
  const send = (type: 'pagehide' | 'pageshow') =>
    page.evaluate((type) => void dispatchEvent(new PageTransitionEvent(type, { persisted: true })), type);

  for (let trip = 1; trip <= 2; trip++) {
    await send('pagehide');
    expect(await alive(), 'contexts alive after leaving').toBe(0);

    await send('pageshow');
    // Until then the old picture can still be there; a new context begins with an empty one.
    await expect.poll(alive, 'contexts alive after the return').toBe(1);
    await expectPicture(page, photo);
  }
  await expect(page.getByText(it.names.map.notAvailable, { exact: true })).not.toBeVisible();
});
