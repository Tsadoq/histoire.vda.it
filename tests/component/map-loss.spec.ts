import { test, type Page } from '@playwright/test';
import it from '../../src/texts/it.json' with { type: 'json' };
import {
  address,
  canvasOf,
  comeCloser,
  expect,
  expectMap,
  expectPicture,
  patience,
  photographAfter,
  photographAtRest,
  withoutTransitions,
} from './map';

test.describe.configure({ timeout: 4 * patience });
// The camera then takes its new place at once.
test.use({ contextOptions: { reducedMotion: 'reduce' }, actionTimeout: patience });

const messageOf = (page: Page) => page.getByText(it.names.map.notAvailable, { exact: true });

/** What the test needs in the page: the browser gives this extension only while the context is there. */
interface Loss {
  extension?: WEBGL_lose_context;
  /** Whether the test took the context away, so that the page cannot get it back by itself, as at a real loss. */
  isTaken: boolean;
  /** Whether the page has heard of the loss. */
  isHeard: boolean;
  /** How many frames the page drew since the context last went or came back. */
  frames: number;
  /** How often the context came back. */
  returns: number;
  /** How many decoded pictures the page has not closed. */
  unclosed: number;
}

async function open(page: Page) {
  await withoutTransitions(page);
  await page.addInitScript(() => {
    const loss: Loss = {
      isTaken: false,
      isHeard: false,
      frames: 0,
      returns: 0,
      unclosed: 0,
    };
    Object.assign(window, { loss });
    // The events of a canvas do not bubble, but the window hears them on their way down.
    addEventListener('webglcontextlost', () => Object.assign(loss, { isHeard: true, frames: 0 }), true);
    addEventListener(
      'webglcontextrestored',
      () => Object.assign(loss, { isTaken: false, isHeard: false, frames: 0, returns: loss.returns + 1 }),
      true,
    );

    const methods = WebGL2RenderingContext.prototype as unknown as Record<string, (...args: unknown[]) => void>;
    const { clear } = methods;
    methods.clear = function (this: WebGL2RenderingContext, ...args) {
      loss.frames++;
      clear!.apply(this, args);
    };

    // When WebKit really loses a context, the pictures it decoded before are lost too, and so is the use of the extension.
    // The files it kept as a `Blob` can be lost with them.
    const pictures = new Set<ImageBitmap>();
    const { close } = ImageBitmap.prototype;
    addEventListener('webglcontextlost', () => pictures.forEach((picture) => close.call(picture)), true);
    const files = new WeakMap<Blob, number>();
    const decode = createImageBitmap as (file: Blob, ...rest: unknown[]) => Promise<ImageBitmap>;
    window.createImageBitmap = async (...args: unknown[]) => {
      const [file, ...rest] = args as [Blob, ...unknown[]];
      if (!files.has(file)) files.set(file, loss.returns);
      if (files.get(file) !== loss.returns) throw new DOMException('The file is gone.', 'InvalidStateError');
      const picture = await decode(file, ...rest);
      pictures.add(picture);
      loss.unclosed++;
      picture.close = () => {
        loss.unclosed--;
        close.call(picture);
      };
      return picture;
    };
    const getExtension = WebGL2RenderingContext.prototype.getExtension as (name: string) => WEBGL_lose_context | null;
    WebGL2RenderingContext.prototype.getExtension = function (this: WebGL2RenderingContext, name: string) {
      const extension = getExtension.call(this, name);
      if (name !== 'WEBGL_lose_context' || !extension) return extension;
      loss.extension = extension;
      const { returns } = loss;
      return {
        loseContext: () => returns === loss.returns && extension.loseContext(),
        restoreContext: () => !loss.isTaken && extension.restoreContext(),
      };
    } as typeof WebGL2RenderingContext.prototype.getExtension;

  });
  await page.goto(address);
}

const lossOf = (page: Page) => page.evaluate(() => (window as unknown as { loss: Loss }).loss);

const expectLost = (page: Page) => expect.poll(async () => (await lossOf(page)).isHeard).toBe(true);

async function lose(page: Page) {
  await canvasOf(page).evaluate((canvas: HTMLCanvasElement) => {
    const { loss } = window as unknown as { loss: Loss };
    canvas.getContext('webgl2')!.getExtension('WEBGL_lose_context');
    loss.isTaken = true;
    loss.extension!.loseContext();
  });
  await expectLost(page);
}

const isLost = (page: Page) =>
  canvasOf(page).evaluate((canvas: HTMLCanvasElement) => canvas.getContext('webgl2')!.isContextLost());

async function expectBack(page: Page) {
  await expect.poll(() => isLost(page), 'the context is lost').toBe(false);
  // WebKit goes on showing the old picture during the loss, so a photo alone would prove nothing.
  await expect.poll(async () => (await lossOf(page)).frames, 'drawing after the return').toBeGreaterThan(0);
}

/** The browser gives a context back only to a page that asked for it when it heard of the loss. */
const giveBack = (page: Page) =>
  page.evaluate(() => (window as unknown as { loss: Loss }).loss.extension!.restoreContext());

async function restore(page: Page) {
  await giveBack(page);
  await expectBack(page);
}

/** What a page hears that the browser keeps while the visitor is on another one; several are sent without a pause. */
const send = (page: Page, ...types: ('pagehide' | 'pageshow')[]) =>
  page.evaluate((types) => {
    for (const type of types) dispatchEvent(new PageTransitionEvent(type, { persisted: true }));
  }, types);

/** Fails when WebGL reports an error, or when the page still holds a decoded picture. */
async function expectNothingLeft(page: Page) {
  const error = await canvasOf(page).evaluate((canvas: HTMLCanvasElement) => canvas.getContext('webgl2')!.getError());
  expect(error, 'WebGL error').toBe(0);
  await expect.poll(async () => (await lossOf(page)).unclosed, 'pictures not closed').toBe(0);
}

test('the map and its names come back as they were, each time the browser drops it', { tag: '@phone' }, async ({ page }) => {
  await open(page);
  await expectMap(page);
  let before = await comeCloser(page);
  await canvasOf(page).focus();
  for (const key of ['ArrowRight', 'Shift+ArrowLeft', 'Shift+ArrowUp']) {
    before = await photographAfter(page, () => page.keyboard.press(key));
  }

  for (let time = 1; time <= 2; time++) {
    await lose(page);
    await restore(page);
    await expectPicture(page, before);
    await expectNothingLeft(page);
  }
  await expect(messageOf(page)).not.toBeVisible();
});

test('a visitor who leaves and returns at once, or during a loss, finds the map as it was', { tag: '@phone' }, async ({ page }) => {
  await open(page);
  await expectMap(page);
  const before = await photographAtRest(page);

  // The page then hears of the loss only when the visitor is already back.
  await send(page, 'pagehide', 'pageshow');
  await expectBack(page);
  await expectPicture(page, before);
  await expectNothingLeft(page);

  const { returns } = await lossOf(page);
  // The browser may stop the page right after this event.
  const opacity = await canvasOf(page).evaluate(async (canvas) => {
    dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
    await Promise.resolve();
    return getComputedStyle(canvas).opacity;
  });
  expect(opacity, 'opacity of the map').toBe('0');
  await page.waitForTimeout(500);
  expect(await isLost(page), 'the map is freed while the visitor is away').toBe(true);
  expect((await lossOf(page)).returns, 'returns while the visitor is away').toBe(returns);
  await send(page, 'pageshow');
  await expectBack(page);

  await lose(page);
  await send(page, 'pagehide');
  await giveBack(page);
  await page.waitForTimeout(500);
  expect(await isLost(page), 'what comes back while the visitor is away is freed again').toBe(true);
  await send(page, 'pageshow');
  await expectBack(page);
  await expectPicture(page, before);
  await expectNothingLeft(page);
  await expect(messageOf(page)).not.toBeVisible();
});
