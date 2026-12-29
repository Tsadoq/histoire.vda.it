import { test, type Page, type Route } from '@playwright/test';
import { languages } from '../../src/languages';
import en from '../../src/texts/en.json' with { type: 'json' };
import fr from '../../src/texts/fr.json' with { type: 'json' };
import it from '../../src/texts/it.json' with { type: 'json' };
import { address, canvasOf, expect, expectMap, holdMap, measure, patience, photograph, pixelsOf, withoutNames, withoutTransitions } from './map';
import { panelOf, withoutWebGL2 } from './name-list';

test.describe.configure({ timeout: 3 * patience });

const texts = { it, fr, en };

const stillOf = (page: Page) => page.locator('main picture img');
const messageOf = (page: Page, language: keyof typeof texts) =>
  page.getByText(texts[language].names.map.notAvailable, { exact: true });

/** Without a map the list of names is open, over a part of the still picture. */
const closeList = (page: Page, language: keyof typeof texts = 'it') =>
  panelOf(page, language).getByRole('button', { name: texts[language].names.close, exact: true }).click();

interface Drawing {
  /** How often the page cleared the canvas or drew on it. */
  calls: number;
  triangles: number;
  firstFrame?: string;
  /** How long the canvas takes to fade in, from the moment it starts to. */
  fadeTime?: string;
  /** At each frame of the browser, the opacity of the canvas and whether the still picture shows in full. */
  fade: { canvas: number; still: boolean }[];
}

/** Follows what the page draws from its start, without the names; the terrain can be left out of the drawing. */
async function openMap(page: Page, { withoutTerrain = false, fading = false } = {}) {
  await withoutNames(page);
  if (!fading) await withoutTransitions(page);
  await page.addInitScript((withoutTerrain) => {
    const drawing: Drawing = { calls: 0, triangles: 0, fade: [] };
    Object.assign(window, { drawing });

    const methods = WebGL2RenderingContext.prototype as unknown as Record<string, (...args: unknown[]) => void>;
    const names = ['clear', 'drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced'];
    for (const name of names) {
      const original = methods[name]!;
      methods[name] = function (this: WebGL2RenderingContext, ...args) {
        drawing.calls++;
        if (name === 'drawElements') {
          drawing.triangles = (args[1] as number) / 3;
          if (withoutTerrain) return;
        }
        original.apply(this, args);
        if (name !== 'clear' && drawing.firstFrame === undefined) {
          drawing.firstFrame = '';
          // By then the rest of the frame is drawn, and the browser has not yet emptied the canvas.
          queueMicrotask(() => (drawing.firstFrame = (this.canvas as HTMLCanvasElement).toDataURL()));
        }
      };
    }

    addEventListener('transitionrun', ({ target, propertyName }) => {
      if (target instanceof HTMLCanvasElement && propertyName === 'opacity') {
        drawing.fadeTime = getComputedStyle(target).transitionDuration;
      }
    });
    const look = () => {
      const canvas = document.querySelector('main canvas.map');
      const still = document.querySelector('main picture img');
      if (canvas) {
        drawing.fade.push({
          canvas: Number(getComputedStyle(canvas).opacity),
          still: !!still?.checkVisibility({ visibilityProperty: true }) && getComputedStyle(still).opacity === '1',
        });
      }
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  }, withoutTerrain);
  await page.goto(address);
}

const drawingOf = (page: Page) => page.evaluate(() => (window as unknown as { drawing: Drawing }).drawing);

/** A photo of the still picture, once the browser has painted it, which WebKit does some time after loading it. */
async function photographStill(page: Page) {
  await expect(stillOf(page)).toBeInViewport();
  let photo = '';
  await expect(async () => {
    photo = await photograph(page, 'img');
    expect((await measure(photo)).filled).toBeGreaterThan(0.12);
  }).toPass({ timeout: patience });
  return photo;
}

/** Fails when the visitor does not see the still picture, for example under something else or after a moment. */
async function expectStillToStay(page: Page) {
  const still = await photographStill(page);
  // Unlike the photo it changes nothing on the page, except that it ends what is still moving.
  const seen = await page.locator('main').screenshot({ animations: 'disabled' });
  const share = await otherShade(still, `data:image/png;base64,${seen.toString('base64')}`);
  expect(share).toBeLessThan(0.2); // 0.034 at most when measured
}

/** The distance in pixels within which 99 of 100 points of either outline have the other outline. */
async function outlineDistance(...photos: [string, string]) {
  const [one, other] = await Promise.all(
    photos.map(async (photo) => {
      const { data, width, height } = await pixelsOf(photo);
      const inside = (x: number, y: number) => data[(y * width + x) * 3]! > 100;
      const outline: [number, number][] = [];
      for (let y = 1; y < height - 1; y++) {
        for (let x = 1; x < width - 1; x++) {
          if (!inside(x, y)) continue;
          if (!inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1)) outline.push([x, y]);
        }
      }
      return outline;
    }),
  );
  const farthest = (from: [number, number][], to: [number, number][]) => {
    const distances = from
      .map(([x, y]) => to.reduce((least, [u, v]) => Math.min(least, (x - u) ** 2 + (y - v) ** 2), Infinity))
      .sort((a, b) => a - b);
    return Math.sqrt(distances[Math.floor(distances.length * 0.99)] ?? Infinity);
  };
  return Math.max(farthest(one!, other!), farthest(other!, one!));
}

/** The share of the ground in the first photo that has another shade in the second, whatever its fine detail. */
async function otherShade(...photos: [string, string]) {
  const [one, other] = await Promise.all(photos.map(pixelsOf));
  const { width, height } = one!;
  // The means of red, green and blue over 5 by 5 pixels.
  const shade = ({ data }: { data: Buffer }, x: number, y: number) => {
    const sums = [0, 0, 0];
    for (let v = y - 2; v <= y + 2; v++) {
      for (let u = x - 2; u <= x + 2; u++) sums.forEach((_, c) => (sums[c]! += data[(v * width + u) * 3 + c]!));
    }
    return sums.map((sum) => sum / 25);
  };
  let ground = 0;
  let differs = 0;
  for (let y = 2; y < height - 2; y++) {
    for (let x = 2; x < width - 2; x++) {
      if (one!.data[(y * width + x) * 3]! < 100) continue;
      ground++;
      const [here, there] = [shade(one!, x, y), shade(other!, x, y)];
      if (here.some((mean, c) => Math.abs(mean - there[c]!) > 40)) differs++;
    }
  }
  return differs / ground;
}

test('the map draws the white ground with its relief, the river and the side walls', async ({ page, context }) => {
  await openMap(page);
  await expectMap(page);
  const { filled, red, dark, foot } = await measure(await photograph(page, 'canvas.map'));

  const bare = await context.newPage();
  await openMap(bare, { withoutTerrain: true });
  await expectMap(bare);
  const without = await measure(await photograph(bare, 'canvas.map'));

  // Each limit lies well apart from the measured values, given here for a wide and a narrow screen.
  expect(filled / without.filled).toBeGreaterThan(3); // 4.4 and 5.5
  expect(red).toBeGreaterThan(0.001); // 0.0042 and 0.0015
  expect(red).toBeLessThan(0.01);
  expect(dark).toBeGreaterThan(0.05); // 0.17 and 0.14, and 0 without the relief
  expect(dark).toBeLessThan(0.4);
  expect(foot).toBeLessThan(210); // 183 and 194, and 238 and 231 without the walls
});

test('the ground is coarser on screens up to 860 px', async ({ page }) => {
  test.skip(page.viewportSize()!.width <= 860, 'sets its own sizes');
  const triangles = async (width: number) => {
    await page.setViewportSize({ width, height: 700 });
    await openMap(page);
    await expectMap(page);
    return (await drawingOf(page)).triangles;
  };

  const fine = await triangles(861);
  expect(fine).toBeGreaterThan(380_000);
  expect(fine / (await triangles(860))).toBeCloseTo(4, 0);
});

test('the still picture shows until the map fades in over it', async ({ page }) => {
  const release = await holdMap(page);
  const asked = page.waitForRequest('**/data/heights.bin');
  await openMap(page, { fading: true });
  await asked;

  await photographStill(page);
  expect(await canvasOf(page).evaluateAll((all) => all.map((canvas) => getComputedStyle(canvas).opacity))).not.toContain('1');
  await expect(messageOf(page, 'it')).not.toBeVisible();

  release();
  await expectMap(page);
  await expect(messageOf(page, 'it')).not.toBeVisible();
  await expect(stillOf(page)).toBeHidden();
  const { fade, fadeTime } = await drawingOf(page);
  expect(fadeTime).toBe('0.5s');
  expect(fade.filter(({ canvas, still }) => canvas < 1 && !still)).toEqual([]);
});

for (const size of [undefined, { width: 1280, height: 720 }, { width: 360, height: 640 }, { width: 820, height: 1180 }]) {
  test(`the map starts where the still picture was${size ? `, at ${size.width}x${size.height}` : ''}`, async ({ page }) => {
    const wide = page.viewportSize()!.width > 860;
    test.skip(!!size && size.width > 860 !== wide, 'a size for the other screens');
    if (size) await page.setViewportSize(size);

    const release = await holdMap(page);
    await openMap(page);
    const still = await photographStill(page);
    release();
    await expectMap(page);

    expect(await outlineDistance((await drawingOf(page)).firstFrame!, still)).toBeLessThanOrEqual(3);
    const map = await photograph(page, 'canvas.map');
    expect(await outlineDistance(map, still)).toBeLessThanOrEqual(3);
    // At most 0.008 when measured, and 0.048 or more with the relief and the river 10 map units too far east.
    expect(await otherShade(map, still)).toBeLessThan(0.02);
  });
}

test('the map draws only when something changed', async ({ page }) => {
  await openMap(page);
  await expectMap(page);
  const calls = async () => (await drawingOf(page)).calls;
  const expectRest = () =>
    expect(async () => {
      const before = await calls();
      await page.waitForTimeout(500);
      expect(await calls()).toBe(before);
    }).toPass({ timeout: patience });

  await expectRest();
  const before = await calls();
  const { width, height } = page.viewportSize()!;
  await page.setViewportSize({ width: Math.round(width * 0.8), height: Math.round(height * 0.6) });
  await expect.poll(calls).toBeGreaterThan(before);
  await expectRest();
  const { drawn, shown } = await canvasOf(page).evaluate((canvas: HTMLCanvasElement) => ({
    drawn: [canvas.width, canvas.height],
    shown: [canvas.clientWidth, canvas.clientHeight],
  }));
  expect(shown[0]).toBe(Math.round(width * 0.8));
  expect(drawn).toEqual(shown);
  // The second frame has everything too.
  const photo = await photograph(page, 'canvas.map');
  expect(await outlineDistance(photo, await photographStill(page))).toBeLessThanOrEqual(3);
  const { filled, red, dark } = await measure(photo);
  expect(filled).toBeGreaterThan(0.12);
  expect(red).toBeGreaterThan(0.001);
  expect(dark).toBeGreaterThan(0.05);
});

for (const density of [1, 2, 3]) {
  test.describe(() => {
    test.use({ deviceScaleFactor: density });

    test(`the map is sharp on a screen of density ${density}, without needless work`, async ({ page }) => {
      await openMap(page);
      await expectMap(page);

      const { width, height, smooth, shown } = await canvasOf(page).evaluate((canvas: HTMLCanvasElement) => ({
        width: canvas.width,
        height: canvas.height,
        smooth: canvas.getContext('webgl2')!.getContextAttributes()!.antialias,
        shown: [canvas.clientWidth, canvas.clientHeight] as const,
      }));
      const drawn = Math.min(density, 2);
      expect([width, height]).toEqual([shown[0] * drawn, shown[1] * drawn]);
      // On dense screens the pixels are fine enough without smoothing.
      expect(smooth).toBe(density === 1);
      expect(await outlineDistance(await photograph(page, 'canvas.map'), await photographStill(page))).toBeLessThanOrEqual(3);
    });
  });
}

test('a browser that does not know AVIF shows the same still picture as WebP', async ({ page }) => {
  await holdMap(page);
  const picture = async () => {
    await openMap(page);
    await photographStill(page);
    return stillOf(page).evaluate(({ currentSrc, naturalWidth }: HTMLImageElement) => ({ currentSrc, naturalWidth }));
  };
  const avif = await picture();
  expect(avif.currentSrc).toMatch(/\.avif$/);

  await page.route(`**${address}`, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replaceAll('image/avif', 'image/unknown') });
  });

  const webp = await picture();
  expect(webp.currentSrc).toMatch(/\.webp$/);
  // The one for the same screens.
  expect(webp.naturalWidth).toBe(avif.naturalWidth);
});

test('the map takes its pictures as WebP when AVIF cannot be read', async ({ page, context }) => {
  await openMap(page);
  await expectMap(page);

  const other = await context.newPage();
  await other.route('**/*.avif', (route) => route.fulfill({ contentType: 'image/avif', body: 'not a picture' }));
  await openMap(other);
  await expectMap(other);

  const photo = await photograph(other, 'canvas.map');
  expect(await otherShade(await photograph(page, 'canvas.map'), photo)).toBeLessThan(0.005);
  expect((await measure(photo)).red).toBeGreaterThan(0.001);
});

const refused = (route: Route) => route.fulfill({ status: 503, contentType: 'text/html', body: '<p>Service unavailable</p>' });

test('the map appears although none of its files loads at first', async ({ page }) => {
  const requests = new Map<string, number>();
  await page.route(/(heights|relief|river)[^/]*$/, (route) => {
    const file = new URL(route.request().url()).pathname;
    requests.set(file, (requests.get(file) ?? 0) + 1);
    if (requests.get(file) === 1) return route.abort();
    if (requests.get(file) === 2) return refused(route);
    return route.continue();
  });
  await openMap(page);
  await expectMap(page);
  // The heights, the relief and the river, each at its third request.
  expect([...requests.values()]).toEqual([3, 3, 3]);
});

test('the still picture stays and the page says so when the heights do not load', async ({ page }) => {
  let requests = 0;
  await page.route('**/data/heights.bin', (route) => {
    requests++;
    return refused(route);
  });
  await page.clock.install();
  await page.goto(address);
  // Passes over the pauses between the requests.
  await expect(async () => {
    await page.clock.fastForward(4000);
    expect(requests).toBeGreaterThanOrEqual(5);
  }).toPass({ timeout: patience });

  const message = page.getByText(it.names.map.failed, { exact: true });
  await expect(message).toBeInViewport({ ratio: 1 });
  expect(requests).toBe(5);
  // A trial does all the checks of a click, such as what lies on top, without the click.
  await message.click({ trial: true, timeout: patience });
  await closeList(page);
  await expectStillToStay(page);
  await expect(messageOf(page, 'it')).not.toBeVisible();
});

test('the relief is sharper where the browser can sharpen slopes, and is drawn where it cannot', async ({ page, context }) => {
  await openMap(page);
  await expectMap(page);
  const { detail } = await measure(await photograph(page, 'canvas.map'));

  const plain = await context.newPage();
  await plain.addInitScript(() => {
    WebGL2RenderingContext.prototype.getExtension = () => null;
  });
  await openMap(plain);
  await expectMap(plain);
  const without = await measure(await photograph(plain, 'canvas.map'));

  expect(detail / without.detail).toBeGreaterThan(1.02); // 1.06 to 1.13
});

const faults = [
  {
    fault: 'cannot build its program',
    reason: /^Error: .*program/,
    cause: () => {
      WebGL2RenderingContext.prototype.linkProgram = () => {};
    },
  },
  {
    fault: 'has no room for its pictures',
    reason: /^Error: .*WebGL error/,
    cause: () => {
      const { texImage2D } = WebGL2RenderingContext.prototype;
      WebGL2RenderingContext.prototype.texImage2D = function (this: WebGL2RenderingContext) {
        // Larger than any graphics card allows.
        (texImage2D as (...args: unknown[]) => void).call(this, this.TEXTURE_2D, 0, this.R8, 2 ** 30, 1, 0, this.RED, this.UNSIGNED_BYTE, null);
      } as unknown as typeof texImage2D;
    },
  },
];
for (const { fault, reason, cause } of faults) {
  test(`a browser that has WebGL2 but ${fault} keeps the still picture and says why`, async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (entry) => entry.type() === 'error' && errors.push(entry.text()));
    await page.addInitScript(cause);
    await page.goto(address);

    await expect(messageOf(page, 'it')).toBeInViewport({ ratio: 1 });
    // Dark enough to read on the glass, whatever lies below it.
    await expect(messageOf(page, 'it')).toHaveCSS('color', 'rgb(29, 29, 31)');
    await closeList(page);
    await expectStillToStay(page);
    await expect.poll(() => errors).toContainEqual(expect.stringMatching(reason));
  });
}

test('the message about the names leaves the buttons of the map free', async ({ page }) => {
  test.skip(page.viewportSize()!.width > 860, 'only there the buttons stand at the top');
  await page.route('**/data/names.json', (route) => route.abort());
  await page.goto('/fr/noms-et-origines/');
  await expectMap(page);
  const { x, width } = (await page.getByText(fr.names.failed, { exact: true }).boundingBox({ timeout: patience }))!;
  const buttons = (await page.getByRole('button', { name: fr.names.map.closer, exact: true }).boundingBox())!;
  expect(x + width).toBeLessThanOrEqual(buttons.x);
});

for (const withMap of [true, false]) {
  test(`other content of the page lies above the ${withMap ? 'map' : 'still picture'}`, async ({ page }) => {
    // In the middle of the valley, first in `<main>` and without a position, where it is covered most easily.
    const { width, height } = page.viewportSize()!;
    const place = `margin: ${Math.round(height / 2)}px 0 0 ${Math.round(width / 2)}px; width: 60px; height: 30px`;
    await page.route(`**${address}`, async (route) => {
      const response = await route.fetch();
      const note = `<div id="note" style="${place}; background: #0f0"></div>`;
      await route.fulfill({ response, body: (await response.text()).replace(/<main[^>]*>/, `$&${note}`) });
    });
    if (withMap) {
      await openMap(page);
      await expectMap(page);
    } else {
      await withoutWebGL2(page);
      await page.goto(address);
      await expect(messageOf(page, 'it')).toBeVisible();
      await closeList(page);
      await photographStill(page);
    }

    const note = page.locator('#note');
    await note.click({ trial: true, timeout: patience });
    const photo = `data:image/png;base64,${(await note.screenshot()).toString('base64')}`;
    // One colour alone, so nothing of the valley lies over it.
    expect((await measure(photo)).filled).toBe(0);
  });
}

for (const language of languages) {
  test(`without WebGL2 the page in ${language} keeps the still picture and says why`, async ({ page }) => {
    await withoutWebGL2(page);
    const asked: string[] = [];
    page.on('request', (request) => asked.push(new URL(request.url()).pathname));
    await page.goto(address.replace('it', language));

    await expect(messageOf(page, language)).toBeInViewport({ ratio: 1 });
    await closeList(page, language);
    await expectStillToStay(page);
    // What only the map needs is not downloaded.
    expect(asked).not.toContain('/data/heights.bin');
  });
}
