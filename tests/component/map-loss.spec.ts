import { test, type Page } from '@playwright/test';
import it from '../../src/texts/it.json' with { type: 'json' };
import {
  address,
  canvasOf,
  comeCloser,
  expect,
  expectMap,
  expectPicture,
  holdMap,
  patience,
  photographAfter,
  photographAtRest,
  withoutNames,
  withoutTransitions,
} from './map';

test.describe.configure({ timeout: 4 * patience });
// The camera then takes its new place at once.
test.use({ contextOptions: { reducedMotion: 'reduce' }, actionTimeout: patience });

const messageOf = (page: Page) => page.getByText(it.names.map.notAvailable, { exact: true });

const stillOf = (page: Page) => page.locator('main picture img');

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
  /** How many pictures the browser still decodes. */
  decoding: number;
  /** How many decoded pictures the page does not have yet. */
  waiting: number;
  /** How many decoded pictures the page has not closed. */
  unclosed: number;
  /** While this waits, the page does not get the decoded pictures. */
  held?: Promise<void>;
  release?: () => void;
  /** Whether the page has shown a message, if only for a moment: a screen reader would read it out. */
  hasWarned: boolean;
  /** What the map drew with last, which says where the camera stands. */
  matrix: number[];
}

/** Opens the page of the map without its names, on request with a loss at the moment the first program is built. */
async function open(page: Page, { loseWhileBuilding = false } = {}) {
  await withoutTransitions(page);
  await withoutNames(page);
  await page.addInitScript((loseWhileBuilding) => {
    const loss: Loss = {
      isTaken: false,
      isHeard: false,
      frames: 0,
      returns: 0,
      decoding: 0,
      waiting: 0,
      unclosed: 0,
      hasWarned: false,
      matrix: [],
    };
    Object.assign(window, { loss });
    const look = () => (loss.hasWarned ||= !!document.querySelector('main [role=alert]'));
    new MutationObserver(look).observe(document, { childList: true, subtree: true });
    // The events of a canvas do not bubble, but the window hears them on their way down.
    addEventListener('webglcontextlost', () => Object.assign(loss, { isHeard: true, frames: 0 }), true);
    addEventListener(
      'webglcontextrestored',
      () => Object.assign(loss, { isTaken: false, isHeard: false, frames: 0, returns: loss.returns + 1 }),
      true,
    );

    const methods = WebGL2RenderingContext.prototype as unknown as Record<string, (...args: unknown[]) => void>;
    const { clear, linkProgram } = methods;
    methods.clear = function (this: WebGL2RenderingContext, ...args) {
      loss.frames++;
      clear!.apply(this, args);
    };

    const { uniformMatrix4fv } = WebGL2RenderingContext.prototype;
    WebGL2RenderingContext.prototype.uniformMatrix4fv = function (at, transpose, matrix, ...rest) {
      loss.matrix = [...matrix];
      uniformMatrix4fv.call(this, at, transpose, matrix, ...rest);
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
      loss.decoding++;
      const picture = await decode(file, ...rest).finally(() => loss.decoding--);
      pictures.add(picture);
      loss.waiting++;
      loss.unclosed++;
      picture.close = () => {
        loss.unclosed--;
        close.call(picture);
      };
      await loss.held;
      loss.waiting--;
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

    if (!loseWhileBuilding) return;
    methods.linkProgram = function (this: WebGL2RenderingContext, ...args) {
      methods.linkProgram = linkProgram!;
      this.getExtension('WEBGL_lose_context');
      loss.isTaken = true;
      loss.extension!.loseContext();
      linkProgram!.apply(this, args);
    };
  }, loseWhileBuilding);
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

/** Lets the browser decode pictures from now on, but the page gets them only after `release`. */
const holdPictures = (page: Page) =>
  page.evaluate(() => {
    const { loss } = window as unknown as { loss: Loss };
    loss.held = new Promise((resolve) => (loss.release = resolve));
  });

const release = (page: Page) => page.evaluate(() => (window as unknown as { loss: Loss }).loss.release!());

/** Waits until the context is back after `act`, and all that the page then decodes at once is decoded. */
async function expectHalfway(page: Page, act: () => Promise<void>) {
  const { returns } = await lossOf(page);
  await act();
  await expect
    .poll(async () => {
      const loss = await lossOf(page);
      return loss.returns > returns && !loss.decoding;
    }, 'the context is back and the pictures are decoded')
    .toBe(true);
}

/** Waits until the page is as it was before the map was drawn. */
async function expectStill(page: Page) {
  await expect(stillOf(page)).toBeVisible();
  await expect(canvasOf(page)).toHaveCSS('opacity', '0');
  await expect(page.getByRole('button', { name: it.names.map.closer, exact: true })).toHaveCount(0);
  await expect(messageOf(page)).not.toBeVisible();
}

/** From now on the time of the page stands still and goes on only with `page.clock`. */
async function stopTime(page: Page) {
  await page.clock.install();
  await page.clock.pauseAt(Date.now() + 60_000);
}

/** Fails when WebGL reports an error, or when the page still holds a decoded picture. */
async function expectNothingLeft(page: Page) {
  const error = await canvasOf(page).evaluate((canvas: HTMLCanvasElement) => canvas.getContext('webgl2')!.getError());
  expect(error, 'WebGL error').toBe(0);
  await expect.poll(async () => (await lossOf(page)).unclosed, 'pictures not closed').toBe(0);
}

const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();

test('the map comes back as it was, each time the browser drops it', async ({ page }) => {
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

test('the still picture stands in for the map from a loss until the next frame', async ({ page }) => {
  await open(page);
  await expectMap(page);
  const closer = await comeCloser(page);

  await holdPictures(page);
  await lose(page);
  const { width, height } = page.viewportSize()!;
  /** Makes the map draw at once, if it can, by a change of its size. */
  const expectNoFrame = async () => {
    for (const less of [50, 0]) {
      await page.setViewportSize({ width, height: height - less });
      // The browser would pass over a size that changes back at once.
      await page.waitForTimeout(300);
    }
    expect((await lossOf(page)).frames, 'frames').toBe(0);
    await expectStill(page);
  };
  await expectNoFrame();
  await expectHalfway(page, () => giveBack(page));
  // Without pictures that wait, the page has decoded in another way, and may have drawn the map already.
  if ((await lossOf(page)).waiting) await expectNoFrame();

  await release(page);
  await expectMap(page);
  await expect(stillOf(page)).not.toBeVisible();
  await expectPicture(page, closer);
  await expectNothingLeft(page);
});

for (const isLeft of [false, true]) {
  test(`the map comes back although ${isLeft ? 'the visitor leaves' : 'the browser drops it again'} during its return`, async ({ page }) => {
    await open(page);
    await expectMap(page);
    const before = await photographAtRest(page);

    await holdPictures(page);
    await lose(page);
    await expectHalfway(page, () => giveBack(page));
    if (isLeft) {
      await send(page, 'pagehide');
      await expectLost(page);
    } else await lose(page);
    await expectHalfway(page, () => (isLeft ? send(page, 'pageshow') : giveBack(page)));

    await release(page);
    await expectMap(page);
    await expectPicture(page, before);
    await expectNothingLeft(page);
  });
}

for (const [moment, isBuilding, isLeft] of [
  ['the browser drops it while its files load', false, false],
  ['the browser drops it while it is put on the graphics card', true, false],
  ['the visitor leaves while its files load and returns', false, true],
] as const) {
  test(`the map still appears when ${moment}`, async ({ page, context }) => {
    const undisturbed = await context.newPage();
    await open(undisturbed);
    await expectMap(undisturbed);
    const expected = await photographAtRest(undisturbed);
    await undisturbed.close();
    await page.bringToFront();

    if (isBuilding) {
      await open(page, { loseWhileBuilding: true });
      await expectLost(page);
    } else {
      const release = await holdMap(page);
      const asked = page.waitForRequest('**/data/heights.bin');
      await open(page);
      await asked;
      if (isLeft) await send(page, 'pagehide');
      else await lose(page);
      expect(await isLost(page), 'the context is lost').toBe(true);
      const arrived = page.waitForResponse('**/data/heights.bin');
      release();
      await (await arrived).finished();
    }

    // Time enough for the map to be built, or to give up.
    await page.waitForTimeout(2000);
    expect((await lossOf(page)).hasWarned, 'a message').toBe(false);
    await expect(stillOf(page)).toBeVisible();

    if (isLeft) {
      await send(page, 'pageshow');
      await expectBack(page);
    } else {
      await restore(page);
    }
    await expectMap(page);
    await expectPicture(page, expected);
    await expectNothingLeft(page);
    expect((await lossOf(page)).hasWarned, 'a message').toBe(false);
  });
}

test('the map appears although the graphics process of the browser ends meanwhile', async ({
  playwright,
  browserName,
  launchOptions,
  baseURL,
  viewport,
}) => {
  test.skip(browserName !== 'chromium', 'only Chromium can end this process on request');
  // Of its own, because a browser that lost this process may refuse the map to the pages of other tests.
  const browser = await playwright.chromium.launch(launchOptions);
  try {
    const page = await browser.newPage({ baseURL, viewport });
    const session = await browser.newBrowserCDPSession();
    await page.route('**/end', async (route) => {
      await session.send('Browser.crashGpuProcess');
      await route.fulfill({ body: '' });
    });
    await page.addInitScript(() => {
      const { linkProgram } = WebGL2RenderingContext.prototype;
      WebGL2RenderingContext.prototype.linkProgram = function (program) {
        WebGL2RenderingContext.prototype.linkProgram = linkProgram;
        // The page stands still until the process has ended.
        const request = new XMLHttpRequest();
        request.open('GET', '/end', false);
        request.send();
        linkProgram.call(this, program);
      };
    });
    await open(page);
    await expectMap(page);
    expect((await lossOf(page)).returns, 'returns of the context').toBeGreaterThan(0);
    await expectNothingLeft(page);
    await expect(messageOf(page)).not.toBeVisible();
  } finally {
    await browser.close();
  }
});

test('a loss does not hide that the files of the map did not load', async ({ page }) => {
  await page.route('**/data/heights.bin', (route) => route.fulfill({ status: 503 }));
  await page.clock.install();
  await open(page);
  const message = page.getByText(it.names.map.failed, { exact: true });
  await expect(async () => {
    // Passes over the pauses between the requests.
    await page.clock.fastForward(4000);
    await expect(message).toBeVisible({ timeout: 100 });
  }).toPass({ timeout: patience });

  await lose(page);
  await page.clock.runFor(1000);
  await expect(message).toBeVisible();
  await expect(messageOf(page)).not.toBeVisible();
});

test('a visitor who leaves and returns at once, or during a loss, finds the map as it was', async ({ page }) => {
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

test.describe(() => {
  test.use({ contextOptions: { reducedMotion: 'no-preference' } });

  test('a glide during which the browser drops the map goes on to its end', async ({ page }) => {
    await open(page);
    await expectMap(page);
    await stopTime(page);
    const camera = async () => (await lossOf(page)).matrix;
    // Longer than a glide takes. A jump draws one frame; all those between would keep a slow computer busy for long.
    const arrive = () => page.clock.fastForward(2000);
    const start = await camera();
    await press(page, it.names.map.closer);
    await arrive();
    const end = await camera();
    expect(end).not.toEqual(start);
    await press(page, it.names.map.wholeValley);
    await arrive();
    expect(await camera()).toEqual(start);

    await press(page, it.names.map.closer);
    await page.clock.fastForward(200);
    const before = await camera();
    await lose(page);
    await page.clock.fastForward(100);
    await restore(page);
    const after = await camera();
    for (const place of [start, before, end]) expect(after).not.toEqual(place);

    await arrive();
    expect(await camera()).toEqual(end);
    await expectNothingLeft(page);
  });
});
