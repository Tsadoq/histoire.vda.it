import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import type { Page } from '@playwright/test';
import sharp from 'sharp';
import { bestDirection, buildCut, type Place } from '../../src/map/cut';
import { readHeights } from '../../src/map/heights';
import type { startMap } from '../../src/map/map';
import { createSurface } from '../../src/map/surface';
import { metre } from '../../src/map/view';
import { canvasOf, photograph, pixelsOf } from './map';

/** What the tests keep in the page. */
interface Kept {
  /** How often the map began a frame, and the matrix from map units to the screen of the last one. */
  frames: number;
  matrix: number[];
  /** How often something was sent to a buffer of the graphics card. */
  sent: number;
  chosen: string[];
  /** Only where a test starts the map itself. */
  map: NonNullable<Awaited<ReturnType<typeof startMap>>>;
  loss: WEBGL_lose_context;
}
export type KeptWindow = typeof window & { kept: Kept };

const file = (path: string) => new URL(`../../${path}`, import.meta.url);

const heights = await readHeights(new Response(readFileSync(file('public/data/heights.bin'))));
const surface = createSurface(heights, new Float32Array());

/** The direction of a cut that opens without one, or its opposite. */
export const bestDirectionAt = (place: Place) => bestDirection(surface, place, 0);

/** The height of the ground in metres so many map units to the right of a place, seen from the side of a direction. */
const groundBeside = ({ x, y }: Place, direction: number, right: number) =>
  surface.height(x + Math.cos(direction) * right, y - Math.sin(direction) * right) / metre;

/** Must run before the page opens. */
const followFrames = (page: Page) =>
  page.addInitScript(() => {
    const kept = { frames: 0, matrix: [] as number[], sent: 0, chosen: [] as string[] };
    Object.assign(window, { kept });
    const { clear, uniformMatrix4fv, bufferData, bufferSubData } = WebGL2RenderingContext.prototype;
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
    WebGL2RenderingContext.prototype.bufferSubData = function (this: WebGL2RenderingContext, ...args: unknown[]) {
      kept.sent++;
      (bufferSubData as (...args: unknown[]) => void).apply(this, args);
    };
  });

export const framesOf = (page: Page) => page.evaluate(() => (window as unknown as KeptWindow).kept.frames);
export const sentOf = (page: Page) => page.evaluate(() => (window as unknown as KeptWindow).kept.sent);
const matrixOf = (page: Page) => page.evaluate(() => (window as unknown as KeptWindow).kept.matrix);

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

/** How steeply the camera looks down, in radians. */
export const pitchOf = async (page: Page) => Math.asin(-(await matrixOf(page))[7]!);

/**
 * The pictures of the ground, all black. The ground is then black too, and what is light on the map is a wall or the
 * floor of a cut.
 */
const black = await sharp({ create: { width: 64, height: 64, channels: 3, background: '#000' } }).png().toBuffer();
const paintGround = (page: Page) =>
  page.route(/\/(relief|river)\.[^/]*(avif|webp)(\?|$)/, (route) => {
    const isModule = route.request().resourceType() === 'script';
    return isModule ? route.fallback() : route.fulfill({ contentType: 'image/png', body: black });
  });

/** Starts the map of `src/map/` alone in an empty page as large as the window, without a name on it. */
export async function openMapAlone(page: Page) {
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
  await paintGround(page);
  await page.route('**/map-alone', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html>
        <html lang="it">
          <meta name="viewport" content="width=device-width, initial-scale=1">
          <title>Map</title>
          <link rel="stylesheet" href="/modules/styles/base.css">
          <link rel="stylesheet" href="/modules/names/App.css">
          <style>main { height: 100vh; contain: strict }</style>
          <main><canvas class="map drawn"></canvas><div class="map-labels"></div></main>
        </html>`,
    }),
  );
  await page.goto('/map-alone');
  await page.evaluate(async (module) => {
    const { startMap: start } = (await import(module)) as { startMap: (...given: unknown[]) => ReturnType<typeof startMap> };
    const labels = document.querySelector('.map-labels');
    const { kept } = window as unknown as KeptWindow;
    let started: ReturnType<typeof startMap>;
    await new Promise<void>((resolve, reject) => {
      const report = (state: string) => (state === 'drawn' ? resolve() : reject(new Error(`The map is ${state}.`)));
      started = start(document.querySelector('canvas'), report, { labels, choose: (id: string) => kept.chosen.push(id) });
      started.catch(reject);
    });
    kept.map = (await started!)!;
  }, '/modules/map/map');
  await settle(page);
}

/** A place seen from the wall of a cut, in map units: so far to the right of the name, and so far before the wall. */
interface Spot {
  right: number;
  before?: number;
  /** In metres; that of the ground when it is not given. */
  height?: number;
}

/** For each spot the colours that the map has so many pixels below it. */
async function coloursAt(page: Page, { x, y }: Place, direction: number, spots: Spot[]) {
  await settle(page);
  const [matrix, photo] = [await matrixOf(page), await pixelsOf(await photograph(page, 'canvas.map'))];
  const { width, height } = await canvasOf(page).evaluate((canvas: HTMLCanvasElement) => ({
    width: canvas.clientWidth,
    height: canvas.clientHeight,
  }));
  const [sin, cos] = [Math.sin(direction), Math.cos(direction)];
  return spots.map(({ right, before = 0, height: metres }) => {
    const [east, south] = [x + cos * right + sin * before, y - sin * right + cos * before];
    const place = [east, metres === undefined ? surface.height(east, south) : metres * metre, south, 1];
    const row = (r: number) => place.reduce((sum, value, column) => sum + value * matrix[column * 4 + r]!, 0);
    const across = Math.round(((row(0) / row(3) + 1) / 2) * width);
    const down = Math.round(((1 - row(1) / row(3)) / 2) * height);
    return (below: number): readonly [red: number, green: number] => {
      const at = ((down + below) * photo.width + across) * 3;
      return across < 0 || across >= photo.width ? [0, 0] : [photo.data[at] ?? 0, photo.data[at + 1] ?? 0];
    };
  });
}

type Colours = Awaited<ReturnType<typeof coloursAt>>[number];

const share = (colours: Colours[], isRight: (colourAt: Colours) => boolean) => colours.filter(isRight).length / colours.length;
/** Light just below the ground and not above it. The red line counts as dark. */
const isOutline = (colourAt: Colours) => colourAt(6)[1] > 150 && colourAt(-6)[1] <= 150;
const isRed = (colourAt: Colours) =>
  [-3, -2, -1, 0, 1, 2, 3].some((below) => {
    const [red, green] = colourAt(below);
    return red > 150 && green < 90;
  });

/** Along the outline of the wall, to both sides of the name. */
const profile = [-8, -7, -6, -5, -4, 4, 5, 6, 7, 8].map((right) => ({ right }));

/** The share of the outline of the wall through a place that the visitor sees where the ground is. */
export const outlineSeen = async (page: Page, place: Place, direction: number) =>
  share(await coloursAt(page, place, direction, profile), isOutline);

/** The share of the outline along which a red line runs. */
export const lineSeen = async (page: Page, place: Place, direction: number) =>
  share(await coloursAt(page, place, direction, profile), isRed);

/** The share of nine spots all over the floor of a cut that are as light as the floor. */
export async function floorSeen(page: Page, place: Place, direction: number) {
  const { reach, depth, floor } = buildCut(surface, place, direction);
  const spots = [-0.7, 0, 0.7].flatMap((right) =>
    [0.1, 0.5, 0.9].map((before) => ({ right: right * reach, before: before * depth, height: floor / metre })),
  );
  return share(await coloursAt(page, place, direction, spots), (colourAt) => colourAt(0)[1] > 240);
}

/**
 * For the walls at both sides of the cut: the share that is there, darker than the wall
 * through the name and lighter than the ground, and the share along which a red line runs.
 */
export async function sidesSeen(page: Page, place: Place, direction: number) {
  const [sin, cos] = [Math.sin(direction), Math.cos(direction)];
  const { reach } = buildCut(surface, place, direction);
  const spots = [-reach, reach].flatMap((right) =>
    [10, 15, 20, 25, 30].map((before) => {
      const inFront = { x: place.x + sin * before, y: place.y + cos * before };
      return { right, before, top: groundBeside(inFront, direction, right) };
    }),
  );
  const walls = await coloursAt(page, place, direction, spots.map(({ top, ...spot }) => ({ ...spot, height: top - 150 })));
  const edges = await coloursAt(page, place, direction, spots.map(({ top, ...spot }) => ({ ...spot, height: top })));
  return {
    wall: share(walls, (colourAt) => colourAt(0)[1] > 160 && colourAt(0)[1] < 235),
    line: share(edges, isRed),
  };
}

/** How light the wall is, from 0 to 255, at the heights that are a multiple of 200 m, and halfway between them. */
export async function heightLines(page: Page, place: Place, direction: number) {
  const spots = profile.flatMap(({ right }) => {
    const top = groundBeside(place, direction, right);
    // The wall goes on for more than 300 m below its outline.
    return Array.from({ length: 50 }, (_, at) => ({ right, height: at * 100 })).filter(
      ({ height }) => height < top - 50 && height > top - 300,
    );
  });
  const colours = await coloursAt(page, place, direction, spots);
  const shades = (isLine: boolean) =>
    colours.flatMap((colourAt, at) =>
      (spots[at]!.height % 200 === 0) === isLine ? Math.min(colourAt(-1)[1], colourAt(0)[1], colourAt(1)[1]) : [],
    );
  return { on: shades(true), between: shades(false) };
}

/** The middle of all that has one colour on the map, in CSS pixels from its corner; nothing where there is none. */
export async function middleOf(page: Page, colour: readonly [red: number, green: number, blue: number]) {
  const { data, width } = await pixelsOf(await photograph(page, 'canvas.map'));
  let [count, across, down] = [0, 0, 0];
  for (let at = 0; at < data.length; at += 3) {
    if (colour.some((value, part) => Math.abs(data[at + part]! - value) > 40)) continue;
    count++;
    across += (at / 3) % width;
    down += Math.floor(at / 3 / width);
  }
  return count ? ([across / count, down / count] as const) : undefined;
}
