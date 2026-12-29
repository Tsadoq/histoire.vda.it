import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import type { Page } from '@playwright/test';
import sharp from 'sharp';
import type { Goal } from '../../src/map/camera';
import { buildGround } from '../../src/map/ground';
import { readHeights } from '../../src/map/heights';
import type { startMap } from '../../src/map/map';
import { createSurface, groundOf, type Place } from '../../src/map/surface';
import { onScreen } from '../unit/on-screen';
import { canvasOf, expect, photograph, pixelsOf, withoutTransitions } from './map';

export type ScreenPoint = readonly [across: number, down: number];

/** What the tests keep in the page. */
interface Kept {
  /** How often the map began a frame, and the matrix from map units to the screen of the last one. */
  frames: number;
  matrix: number[];
  /** How often something was sent to a buffer of the graphics card. */
  sent: number;
  /** The names that the map chose. */
  chosen: string[];
  /** Only where a test starts the map itself. */
  map: NonNullable<Awaited<ReturnType<typeof startMap>>>;
  loss: WEBGL_lose_context;
}
export type KeptWindow = typeof window & { kept: Kept };

const file = (path: string) => new URL(`../../${path}`, import.meta.url);

export const heights = await readHeights(new Response(readFileSync(file('public/data/heights.bin'))));
export const surface = createSurface(heights, buildGround(heights, 1).walls);

/** Must run before the page opens. */
export const followFrames = (page: Page) =>
  page.addInitScript(() => {
    const kept = { frames: 0, matrix: [] as number[], sent: 0, chosen: [] as string[] };
    Object.assign(window, { kept });
    const { clear, uniformMatrix4fv, bufferData } = WebGL2RenderingContext.prototype;
    let isNew = false;
    WebGL2RenderingContext.prototype.clear = function (mask) {
      kept.frames++;
      isNew = true;
      clear.call(this, mask);
    };
    // The ground is drawn first, with the matrix that the rest has to fit.
    WebGL2RenderingContext.prototype.uniformMatrix4fv = function (at, transpose, matrix, ...rest) {
      if (isNew) kept.matrix = [...matrix];
      isNew = false;
      uniformMatrix4fv.call(this, at, transpose, matrix, ...rest);
    };
    WebGL2RenderingContext.prototype.bufferData = function (this: WebGL2RenderingContext, ...args: unknown[]) {
      kept.sent++;
      (bufferData as (...args: unknown[]) => void).apply(this, args);
    };
  });

export const matrixOf = (page: Page) => page.evaluate(() => (window as unknown as KeptWindow).kept.matrix);
export const framesOf = (page: Page) => page.evaluate(() => (window as unknown as KeptWindow).kept.frames);
export const sentOf = (page: Page) => page.evaluate(() => (window as unknown as KeptWindow).kept.sent);

/** Waits until the map draws no further frames. */
export const settle = (page: Page) =>
  page.evaluate(async () => {
    const { kept } = window as unknown as KeptWindow;
    for (let count = -1, still = 0; still < 4; ) {
      await new Promise(requestAnimationFrame);
      still = kept.frames === count ? still + 1 : 0;
      count = kept.frames;
    }
  });

/**
 * Gives the ground one grey and leaves out the river, so that whatever has a colour was drawn on top; or makes all of it
 * river.
 */
export async function paintGround(page: Page, grey: '#fff' | '#000', river: '#fff' | '#000' = '#000') {
  const plain = (background: string) =>
    sharp({ create: { width: 64, height: 64, channels: 3, background } }).png().toBuffer();
  const pictures = { relief: await plain(grey), river: await plain(river) };
  await page.route(/\/(relief|river)\.[^/]*(avif|webp)(\?|$)/, (route) => {
    if (route.request().resourceType() === 'script') return route.fallback();
    const body = route.request().url().includes('/relief.') ? pictures.relief : pictures.river;
    return route.fulfill({ contentType: 'image/png', body });
  });
}

/**
 * Starts the map of `src/map/` alone in an empty page as large as the window, without a name on it. The ground can have
 * one grey and no river.
 */
export async function openMapAlone(page: Page, ground?: '#fff' | '#000') {
  await withoutTransitions(page);
  await followFrames(page);
  // The browser gets the modules one by one, without their types; a picture comes as Astro's build hands it over.
  await page.route('**/modules/**', (route) => {
    const { pathname, search } = new URL(route.request().url());
    const path = pathname.replace(/^.*\/modules\//, 'src/');
    if (path.endsWith('.css')) return route.fulfill({ contentType: 'text/css', body: readFileSync(file(path)) });
    const type = /\.(avif|webp)$/.exec(path)?.[1];
    if (type && search) return route.fulfill({ contentType: `image/${type}`, body: readFileSync(file(path)) });
    const body = type
      ? `export default { src: '${pathname}?picture' }`
      : stripTypeScriptTypes(readFileSync(file(`${path}.ts`), 'utf8'));
    return route.fulfill({ contentType: 'text/javascript', body });
  });
  if (ground) await paintGround(page, ground);
  await page.route('**/map-alone', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html>
        <html lang="it">
          <meta name="viewport" content="width=device-width, initial-scale=1">
          <title>Map</title>
          <link rel="stylesheet" href="/modules/styles/base.css">
          <link rel="stylesheet" href="/modules/names/App.css">
          <style>:root { --font-geologica: sans-serif } main { height: 100vh; contain: strict }</style>
          <main><canvas class="map drawn"></canvas><div class="map-labels"></div></main>
        </html>`,
    }),
  );
  await page.goto('/map-alone');
  await page.evaluate(async (module) => {
    const { kept } = window as unknown as KeptWindow;
    const { startMap: start } = (await import(module)) as { startMap: typeof startMap };
    const canvas = document.querySelector('canvas')!;
    const labels = document.querySelector<HTMLElement>('.map-labels')!;
    await new Promise<void>((resolve, reject) => {
      const report = (state?: string) => (state === 'drawn' ? resolve() : reject(new Error(`The map is ${state}.`)));
      start(canvas, report, { labels, choose: (id) => kept.chosen.push(id) }).then((map) => {
        if (map) kept.map = map;
      }, reject);
    });
  }, '/modules/map/map');
  await settle(page);
}

export async function fly(page: Page, goal: Goal) {
  await page.evaluate((goal) => (window as unknown as KeptWindow).kept.map.fly(goal), goal);
  await settle(page);
}

/** Takes the map from the graphics card, as a browser can do at any time. */
export const lose = (page: Page) =>
  canvasOf(page).evaluate(async (canvas: HTMLCanvasElement) => {
    const { kept } = window as unknown as KeptWindow;
    kept.loss ??= canvas.getContext('webgl2')!.getExtension('WEBGL_lose_context')!;
    const heard = new Promise((resolve) => canvas.addEventListener('webglcontextlost', resolve, { once: true }));
    kept.loss.loseContext();
    await heard;
  });

/** Gives it back, and waits until the map is drawn again. */
export async function restore(page: Page) {
  const frames = await framesOf(page);
  await page.evaluate(() => (window as unknown as KeptWindow).kept.loss.restoreContext());
  // WebKit goes on showing the old picture during the loss, so a photo alone would prove nothing.
  await expect.poll(() => framesOf(page), 'frames after the return').toBeGreaterThan(frames);
  await settle(page);
  const stateOf = (canvas: HTMLCanvasElement) => {
    const gl = canvas.getContext('webgl2')!;
    return { isLost: gl.isContextLost(), error: gl.getError() };
  };
  expect(await canvasOf(page).evaluate(stateOf)).toEqual({ isLost: false, error: 0 });
}

/** Where places are on the canvas in the last frame, in CSS pixels; on the ground when they have no height. */
export async function spotsOf(page: Page, places: readonly (Place & { height?: number })[]): Promise<ScreenPoint[]> {
  const [matrix, width, height] = await canvasOf(page).evaluate(
    (canvas) => [(window as unknown as KeptWindow).kept.matrix, canvas.clientWidth, canvas.clientHeight] as const,
  );
  return places.map((place) => {
    const at = onScreen(matrix, width, height, [place.x, place.height ?? groundOf(surface, place).height, place.y]);
    return [at.x, at.y];
  });
}

// No ground, river or wall has either of them, but a red line before the blue behind the map looks like magenta.
export const green = '#00c800';
export const magenta = '#ff00ff';

/** The pixels of the map in the hue of one of the two colours above, whatever the smoothing at an edge. */
export async function spotOf(page: Page, colour: typeof green | typeof magenta) {
  const { data, width } = await pixelsOf(await photograph(page, 'canvas.map'));
  const spot = { pixels: 0, left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (let at = 0; at < data.length; at += 3) {
    const [r, g, b] = [data[at]!, data[at + 1]!, data[at + 2]!];
    const lead = colour === green ? g - Math.max(r, b) : Math.min(r, b) - g;
    if (lead < 60) continue;
    const [x, y] = [(at / 3) % width, Math.floor(at / 3 / width)];
    spot.pixels++;
    spot.left = Math.min(spot.left, x);
    spot.right = Math.max(spot.right, x + 1);
    spot.top = Math.min(spot.top, y);
    spot.bottom = Math.max(spot.bottom, y + 1);
  }
  return spot;
}

/** The red pixels of a photo of the map, which on white ground are the arcs and what else is red on it. */
export async function redOf(photo: string) {
  const { data, width, height } = await pixelsOf(photo);
  const isRed = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return false;
    // Not the blue, which also lies behind the map. A faded red stays below the limit.
    const at = (y * width + x) * 3;
    return data[at]! - data[at + 1]! > 80;
  };
  const pixels: ScreenPoint[] = [];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (isRed(x, y)) pixels.push([x, y]);
  /** In whole red pixels, where one that is half covered counts half. */
  let amount = 0;
  for (let at = 0; at < data.length; at += 3) amount += Math.max(0, data[at]! - data[at + 1]!) / (200 - 16);

  /** Follows the red from one spot, and tells which other spots it comes to. */
  const follow = (from: ScreenPoint, nearby: number) => {
    const near = ([x, y]: ScreenPoint, [toX, toY]: ScreenPoint) => Math.hypot(x - toX, y - toY) <= nearby;
    const reached = pixels.filter((pixel) => near(pixel, from));
    const seen = new Set(reached.map(([x, y]) => y * width + x));
    for (let next = 0; next < reached.length; next++) {
      const [x, y] = reached[next]!;
      // A gap of one pixel is still the same line.
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const at = (y + dy) * width + x + dx;
          if (seen.has(at) || !isRed(x + dx, y + dy)) continue;
          seen.add(at);
          reached.push([x + dx, y + dy]);
        }
      }
    }
    return (to: ScreenPoint) => reached.some((pixel) => near(pixel, to));
  };
  return { pixels, amount, follow, width, height };
}
