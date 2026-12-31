import { readFileSync } from 'node:fs';
import { test, type Locator, type Page } from '@playwright/test';
import { numbersAt, type Columns } from '../../src/clouds/places';
import { metre, starts } from '../../src/map/view';
import it from '../../src/texts/it.json' with { type: 'json' };
import { canvasOf, differentPixels, expect, expectMap, expectPicture, measure, patience, photograph, photographAtRest, pixelsOf, withoutTransitions } from './map';
import { followFrames, matrixOf, spotsOf, type KeptWindow, type ScreenPoint } from './map-alone';

test.describe.configure({ timeout: 8 * patience });
test.use({ actionTimeout: patience, hasTouch: true });

const texts = it.clouds;

const columns = JSON.parse(readFileSync(new URL('../../public/data/above.json', import.meta.url), 'utf8')) as Columns;
const places = columns.id.map((id, row) => ({
  id,
  name: columns.name[row]!,
  x: columns.x[row]!,
  y: columns.y[row]!,
  metres: columns.height[row]!,
  /** In map units. */
  height: columns.height[row]! * metre,
}));
type Place = (typeof places)[number];

/** What these tests keep in the page, besides what `followFrames` keeps. */
interface Watched {
  /** The matrix of each frame since the last look, with the cloud top that it shows, in map units. */
  frames: { matrix: number[]; top: number }[];
  /** How many layers of clouds the last frame has, and how far they have moved, where 1 is as far as 0. */
  layers: number;
  drift: number;
  /** Without it the frames stay empty, which takes far less time where a test does not look at the picture. */
  isPainting: boolean;
  /** Lets the page have only the time that `tick` gives it. */
  takeClock(): void;
  /** Lets so many milliseconds pass and offers the page a frame, and tells whether it drew one. */
  tick(milliseconds: number): boolean;
}
type WatchedWindow = KeptWindow & { watched: Watched };

async function open(page: Page, path: string) {
  await withoutTransitions(page);
  await followFrames(page);
  await page.addInitScript(() => {
    const { kept } = window as unknown as KeptWindow;
    const methods = WebGL2RenderingContext.prototype;

    const { getUniformLocation, uniform1f, drawArraysInstanced, drawArrays, drawElements } = methods;
    const names = new WeakMap<WebGLUniformLocation, string>();
    methods.getUniformLocation = function (program, name) {
      const at = getUniformLocation.call(this, program, name);
      if (at) names.set(at, name);
      return at;
    };
    methods.uniform1f = function (at, value) {
      const name = at && names.get(at);
      if (name === 'top') watched.frames.push({ matrix: kept.matrix, top: value });
      if (name === 'drift') watched.drift = value;
      uniform1f.call(this, at, value);
    };

    methods.drawArraysInstanced = function (mode, first, count, instances) {
      // The points are strips.
      if (mode === this.TRIANGLES) watched.layers = instances;
      if (watched.isPainting) drawArraysInstanced.call(this, mode, first, count, instances);
    };
    methods.drawArrays = function (...args) {
      if (watched.isPainting) drawArrays.apply(this, args);
    };
    methods.drawElements = function (...args) {
      if (watched.isPainting) drawElements.apply(this, args);
    };

    let time: number | undefined;
    const now = performance.now.bind(performance);
    performance.now = () => time ?? now();
    const ask = requestAnimationFrame.bind(window);
    const waiting = new Map<number, FrameRequestCallback>();
    let asked = 0;
    const run = (id: number, now: number) => {
      const callback = waiting.get(id);
      waiting.delete(id);
      callback?.(now);
    };
    window.requestAnimationFrame = (callback) => {
      const id = ++asked;
      waiting.set(id, callback);
      ask((now) => {
        if (time === undefined) run(id, now);
      });
      return id;
    };
    window.cancelAnimationFrame = (id) => void waiting.delete(id);

    const watched: Watched = {
      frames: [],
      layers: 0,
      drift: 0,
      isPainting: true,
      takeClock: () => (time = now()),
      tick(milliseconds) {
        const { frames } = kept;
        time! += milliseconds;
        for (const id of [...waiting.keys()]) run(id, time!);
        return kept.frames > frames;
      },
    };
    Object.assign(window, { watched });
  });
  await page.goto(path);
  await expectMap(page);
}

/** Waits until the map draws no further frames, also not after a rest that it takes to find out how fast it is. */
const stop = (page: Page) =>
  page.evaluate(async (patience) => {
    const { kept } = window as unknown as KeptWindow;
    const end = performance.now() + patience;
    for (let count = -1, still = 0; still < 20; ) {
      if (performance.now() > end) throw new Error('The map still moves.');
      await new Promise(requestAnimationFrame);
      still = kept.frames === count ? still + 1 : 0;
      count = kept.frames;
    }
  }, 2 * patience);

const paint = (page: Page, isPainting: boolean) =>
  page.evaluate((isPainting) => Object.assign((window as unknown as WatchedWindow).watched, { isPainting }), isPainting);

/** The frames since the last look. */
const framesOf = (page: Page) => page.evaluate(() => (window as unknown as WatchedWindow).watched.frames.splice(0));

const sliderOf = (page: Page) => page.getByRole('slider', { name: texts.cloudTop.label, exact: true });
const noteOf = (page: Page, name?: string) =>
  name ? page.getByRole('region', { name, exact: true }) : page.locator('.place-note');
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

async function setTop(page: Page, top: number) {
  await sliderOf(page).fill(`${top}`);
  await stop(page);
}

const sizeOf = (page: Page) => canvasOf(page).evaluate((canvas) => [canvas.clientWidth, canvas.clientHeight] as const);

/** How the camera of a matrix is turned and tilted, in radians, and its height in map units. */
function cameraOf(matrix: number[]) {
  const row = (r: number) => [0, 1, 2, 3].map((column) => matrix[column * 4 + r]!);
  const [across, up, forward] = [row(0), row(1), row(3)] as [number[], number[], number[]];
  const determinant = (one: number, two: number, three: number) =>
    [[one, two, three], [two, three, one], [three, one, two]].reduce(
      (sum, [a, b, c]) => sum + across[a!]! * (up[b!]! * forward[c!]! - up[c!]! * forward[b!]!),
      0,
    );
  return {
    turn: Math.atan2(-forward[0]!, -forward[2]!),
    tilt: Math.asin(-forward[1]!),
    // It stands where the planes through the middle of the picture and through the lens meet.
    height: -determinant(0, 3, 2) / determinant(0, 1, 2),
  };
}

/** Fails unless each place stands on the canvas, so that the page shows the whole valley. */
async function expectWholeValley(page: Page) {
  const [[width, height], spots] = [await sizeOf(page), await spotsOf(page, places)];
  const outside = places.filter((_, at) => !isIn(spots[at]!, { left: 0, top: 0, right: width, bottom: height }));
  expect(outside.map(({ name }) => name), 'places outside the picture').toStrictEqual([]);
}

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
const isIn = ([x, y]: ScreenPoint, { left, top, right, bottom }: Box, edge = 0) =>
  x > left - edge && x < right + edge && y > top - edge && y < bottom + edge;
const isOver = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const middleOf = ({ left, top, right, bottom }: Box): ScreenPoint => [(left + right) / 2, (top + bottom) / 2];
const wayBetween = ([a, b]: ScreenPoint, [c, d]: ScreenPoint) => Math.hypot(a - c, b - d);

/** Where elements lie on the canvas, what they say, and whether they can be seen. */
const boxesOf = (elements: Locator) =>
  elements.evaluateAll((elements) => {
    const { left: x, top: y } = document.querySelector('canvas.map')!.getBoundingClientRect();
    return elements.map((element) => {
      const { left, top, right, bottom } = element.getBoundingClientRect();
      const isSeen = element.checkVisibility({ visibilityProperty: true, opacityProperty: true });
      return { name: element.textContent!, isSeen, left: left - x, top: top - y, right: right - x, bottom: bottom - y };
    });
  });

/** The names that can be seen on the map. */
const labelsOf = async (page: Page) => (await boxesOf(page.locator('.map-labels > *'))).filter(({ isSeen }) => isSeen);

/** What lies over the map. */
const coversOf = (page: Page) => boxesOf(page.locator('.glass, .map-credit'));

/** The middles of the points on a photo of the map: spots of a grey with a little blue, which nothing else there has. */
async function pointsOn(photo: string) {
  const { data, width } = await pixelsOf(photo);
  const isPoint = (at: number) => {
    const [r, g, b] = [data[at * 3]!, data[at * 3 + 1]!, data[at * 3 + 2]!];
    return Math.abs(r - 85) < 8 && Math.abs(g - 85) < 8 && b - r > 3 && b - r < 11;
  };
  const seen = new Set<number>();
  const points: ScreenPoint[] = [];
  for (let start = 0; start < data.length / 3; start++) {
    if (seen.has(start) || !isPoint(start)) continue;
    const spot = [start];
    seen.add(start);
    for (const at of spot) {
      for (const next of [at - 1, at + 1, at - width, at + width]) {
        if (seen.has(next) || !isPoint(next)) continue;
        seen.add(next);
        spot.push(next);
      }
    }
    // At the edge of a point a single pixel can have the colour by chance.
    if (spot.length < 4) continue;
    const mean = (of: (at: number) => number) => spot.reduce((sum, at) => sum + of(at) + 0.5, 0) / spot.length;
    points.push([mean((at) => at % width), mean((at) => Math.floor(at / width))]);
  }
  return points;
}

/** The names that can be seen, each with its place and where that stands. */
async function namedOf(page: Page) {
  const spots = await spotsOf(page, places);
  return (await labelsOf(page)).map((label) => {
    // Some places share their name.
    const of = places.map((place, at) => ({ label, place, spot: spots[at]! })).filter(({ place }) => place.name === label.name);
    const way = ({ spot: [x, y] }: (typeof of)[number]) =>
      Math.hypot(Math.max(label.left - x, x - label.right, 0), (label.top + label.bottom) / 2 - y);
    return of.sort((a, b) => way(a) - way(b))[0]!;
  });
}
type Named = Awaited<ReturnType<typeof namedOf>>;

/** Checks the names and the points on a map at rest, and returns the names. */
async function expectNamesAndPoints(page: Page, top: number) {
  const [named, covers] = [await namedOf(page), await coversOf(page)];
  const points = await pointsOn(await photograph(page, 'canvas.map'));

  const under = named.filter(({ place }) => place.metres <= top).map(({ place }) => `${place.name}, ${place.metres} m`);
  expect.soft(under, `names under clouds at ${top} m`).toStrictEqual([]);
  const without = named.filter(({ spot }) => !points.some((point) => wayBetween(point, spot) < 1.5));
  expect.soft(without.map(({ place }) => place.name), `names without a point at ${top} m`).toStrictEqual([]);
  const more = points.filter((point) => !named.some(({ spot }) => wayBetween(point, spot) < 1.5));
  expect.soft(more, `points without a name at ${top} m`).toStrictEqual([]);
  const covered = named.filter(({ label }) => covers.some((cover) => isOver(label, cover)));
  expect.soft(covered.map(({ place }) => place.name), `names under a panel at ${top} m`).toStrictEqual([]);
  return named;
}

const idsOf = (named: Named) => named.map(({ place }) => place.id).sort();

/** Whether a press there would reach the map. */
const reachesMap = (page: Page, spot: ScreenPoint) =>
  canvasOf(page).evaluate((canvas, [x, y]) => {
    const { left, top } = canvas.getBoundingClientRect();
    return document.elementFromPoint(left + x, top + y) === canvas;
  }, spot);

/** Of these spots on the canvas, the ones where a press finds the map and neither a name nor a point close by. */
async function emptyOnes(page: Page, spots: readonly ScreenPoint[]) {
  const named = await namedOf(page);
  const isEmpty = await Promise.all(
    spots.map((at) => {
      const isTaken = named.some(({ label, spot }) => isIn(at, label, 2) || wayBetween(at, spot) < 20);
      return !isTaken && reachesMap(page, at);
    }),
  );
  return spots.filter((_, at) => isEmpty[at]);
}

async function drag(page: Page, from: ScreenPoint, to: ScreenPoint, button: 'left' | 'right' = 'left') {
  await page.mouse.move(...from);
  await page.mouse.down({ button });
  await page.mouse.move(...to, { steps: 2 });
  await page.mouse.up({ button });
  await stop(page);
}

/** Fails when the camera is not above the clouds in one of the frames since the last look, in map units. */
async function expectAboveClouds(page: Page, least = 0) {
  const frames = await framesOf(page);
  expect(frames.length).toBeGreaterThan(0);
  const room = Math.min(...frames.map(({ matrix, top }) => cameraOf(matrix).height - top));
  expect(room, 'from the clouds up to the camera').toBeGreaterThan(least);
  return frames;
}

test('at each cloud top the places above it have a name and a point, and only these can be pressed', async ({ page }) => {
  // The clouds are then still from the start, and each change is there at once.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const asked: string[] = [];
  page.on('request', (request) => asked.push(new URL(request.url()).pathname));
  await open(page, '/it/mer-de-nuages/');
  await stop(page);
  await expectWholeValley(page);

  await test.step('the names go and come back with the clouds', async () => {
    const shown = new Map<number, string[]>();
    for (const top of [1500, 2700, 4000, 2700, 1500]) {
      await setTop(page, top);
      const { peaks } = numbersAt(top, columns);
      await expect.soft(page.locator('.cloud-top-sentence')).toContainText(`${peaks} `);
      const ids = idsOf(await expectNamesAndPoints(page, top));
      expect(ids.length, `names at ${top} m`).toBeGreaterThan(3);
      expect.soft(ids, `names at ${top} m, on the way up and down`).toStrictEqual(shown.get(top) ?? ids);
      shown.set(top, ids);
    }

    const lowest = (await namedOf(page)).map(({ place }) => place).reduce((a, b) => (b.metres < a.metres ? b : a));
    const justOver = Math.ceil(lowest.metres / 10) * 10;
    await setTop(page, justOver);
    expect.soft(idsOf(await expectNamesAndPoints(page, justOver)), `${lowest.name} at ${justOver} m`).not.toContain(lowest.id);
  });

  await test.step('without a river and without the walls of the ground, also at the ends of the slider', async () => {
    await setTop(page, 4800);
    const { data } = await pixelsOf(await photograph(page, 'canvas.map'));
    let walls = 0;
    // Darker than any cloud, and with a trace of blue, which the ground does not have.
    for (let at = 0; at < data.length; at += 3) if (data[at]! < 212 && [1, 2, 3].includes(data[at + 2]! - data[at]!)) walls++;
    // 9 without them and 11,124 with them.
    expect.soft(walls, 'pixels of walls').toBeLessThan(1000);
    await setTop(page, 300);
    expect.soft((await measure(await photograph(page, 'canvas.map'))).red).toBe(0);
    expect.soft(asked.filter((path) => path.includes('river'))).toStrictEqual([]);
  });

  await setTop(page, 2700);
  const named = await expectNamesAndPoints(page, 2700);
  const isNamed = (place: Place) => named.some((one) => one.place === place);
  const unnamed = places.filter((place) => place.metres > 2700 && !isNamed(place));
  const covered = places.filter((place) => place.metres <= 2700);

  await test.step('a press where a place without a name lies opens nothing', async () => {
    for (const group of [unnamed, covered]) {
      const spots = await emptyOnes(page, await spotsOf(page, group));
      expect(spots.length).toBeGreaterThan(0);
      for (const spot of spots.slice(0, 8)) await page.mouse.click(...spot);
    }
    await stop(page);
    await expect(noteOf(page)).toHaveCount(0);
  });

  await test.step('a press on a name or its point opens its note, over which no name is written', async () => {
    // As far as possible from its point, so that the name itself is pressed.
    const wayOf = ({ label, spot }: Named[number]) => wayBetween(middleOf(label), spot);
    const longest = [...named].sort((a, b) => wayOf(b) - wayOf(a))[0]!;
    const note = noteOf(page, longest.place.name);
    await page.mouse.click(...middleOf(longest.label));
    await expect(note).toBeVisible();
    await stop(page);
    await expectNamesAndPoints(page, 2700);

    const [empty] = await emptyOnes(page, await spotsOf(page, unnamed));
    await page.mouse.click(...empty!);
    await stop(page);
    await expect(note, 'after a press that misses').toBeVisible();

    const [other] = (await namedOf(page)).filter(({ place }) => place.name !== longest.place.name);
    await page.mouse.click(...other!.spot);
    await expect(noteOf(page, other!.place.name), 'after a press on a point').toBeVisible();

    await button(page, texts.note.close).click();
    await expect(noteOf(page)).toHaveCount(0);
    await stop(page);
    expect(idsOf(await expectNamesAndPoints(page, 2700)), 'after the note').toStrictEqual(idsOf(named));
  });

  await paint(page, false);

  const easternOf = async () => (await namedOf(page)).sort((a, b) => b.label.right - a.label.right)[0]!.label;
  const nameOf = (label: { name: string }) => page.locator('.map-labels').getByText(label.name, { exact: true });

  await test.step('an arrow key on a name moves the map, the name keeps the focus, and Enter opens its note', async () => {
    const before = await easternOf();
    await nameOf(before).focus();
    await page.keyboard.press('ArrowRight');
    await stop(page);
    const after = await easternOf();
    expect(after.name).toBe(before.name);
    expect(before.left - after.left, 'pixels to the left').toBeGreaterThan(30);
    await expect(nameOf(before)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(noteOf(page, before.name)).toBeVisible();
    await button(page, texts.note.close).click();
  });

  await test.step('the right button turns and tilts the model, always above the clouds', async () => {
    await setTop(page, 1500);
    // Over a town, where the camera can go down the farthest.
    const [width, height] = await sizeOf(page);
    const middle: ScreenPoint = [width / 2, height / 2];
    await drag(page, (await spotsOf(page, [places[0]!]))[0]!, middle);
    const before = cameraOf(await matrixOf(page));
    await drag(page, [600, 300], [700, 240], 'right');
    const after = cameraOf(await matrixOf(page));
    expect(Math.abs(after.turn - before.turn), 'turned').toBeGreaterThan(0.3);
    expect(before.tilt - after.tilt, 'tilted').toBeGreaterThan(0.15);

    // As close and as low as it goes.
    await page.mouse.move(...middle);
    await page.mouse.wheel(0, -2500);
    await drag(page, [600, 500], [600, 100], 'right');
    expect(cameraOf(await matrixOf(page)).height, 'the camera, which is lower than clouds can be').toBeLessThan(4000 * metre);
    await framesOf(page);
    await setTop(page, 4000);
    const frames = await expectAboveClouds(page);
    expect(new Set(frames.map(({ top }) => top)).size, 'with less motion the clouds are there at once').toBeLessThan(3);
    await drag(page, [600, 500], [800, 100], 'right');
    await expectAboveClouds(page);
  });
});

/** Puts fingers on the map, moves them and lifts them. The events are made up, since tests in WebKit get no touches. */
async function slide(page: Page, from: ScreenPoint[], to: ScreenPoint[], steps = 10) {
  await canvasOf(page).evaluate(
    (canvas, [from, to, steps]) => {
      const { left, top } = canvas.getBoundingClientRect();
      const send = (type: string, step: number) => {
        from.forEach(([x, y], id) => {
          const event = new PointerEvent(type, {
            pointerId: 100 + id,
            pointerType: 'touch',
            isPrimary: id === 0,
            button: type === 'pointermove' ? -1 : 0,
            buttons: type === 'pointerup' ? 0 : 1,
            clientX: left + x + ((to[id]![0] - x) * step) / steps,
            clientY: top + y + ((to[id]![1] - y) * step) / steps,
            bubbles: true,
            cancelable: true,
          });
          // As the browsers do it for fingers that move at once.
          Object.defineProperty(event, 'timeStamp', { value: step });
          canvas.dispatchEvent(event);
        });
      };
      send('pointerdown', 0);
      for (let step = 1; step <= steps; step++) send('pointermove', step);
      send('pointerup', steps);
    },
    [from, to, steps] as const,
  );
}

/** Moves the map until a place lies under the middle of the panel, where it has neither a name nor a point. */
async function bringUnderPanel(page: Page, place: Place) {
  const panel = (await coversOf(page)).find(({ right, left }) => right - left > 200)!;
  const wanted = middleOf(panel);
  await expect(async () => {
    const [spot] = await spotsOf(page, [place]);
    if (wayBetween(spot!, wanted) > 20) {
      await slide(page, [spot!], [wanted], 1);
      await stop(page);
    }
    expect(wayBetween((await spotsOf(page, [place]))[0]!, wanted)).toBeLessThan(20);
  }).toPass({ timeout: patience });
}

/** The colour of the map, without what lies over it, at a place. */
async function colourAt(page: Page, place: Place) {
  const { data, width } = await pixelsOf(await photograph(page, 'canvas.map'));
  const [[x, y]] = (await spotsOf(page, [place])) as [ScreenPoint];
  const at = (Math.floor(y) * width + Math.floor(x)) * 3;
  return [data[at]!, data[at + 1]!, data[at + 2]!];
}

/** Whether the map shows the ground at a place: that is a pure grey, and the clouds are a little blue or brighter. */
async function showsGround(page: Page, place: Place) {
  const [r, , b] = await colourAt(page, place);
  return b! - r! < 2 && r! < 247;
}

test.describe('on a dense screen', () => {
  test.use({ deviceScaleFactor: 2 });

  test('the model turns with its clouds, which move until they are paused and cost less on a slow phone', { tag: '@phone' }, async ({ page }) => {
    await open(page, '/it/mer-de-nuages/#2700');
    const [width, height] = await sizeOf(page);
    const { pause, move } = texts.cloudTop;
    const sharpness = () => canvasOf(page).evaluate((canvas: HTMLCanvasElement) => canvas.width / canvas.clientWidth);
    expect(await sharpness()).toBe(2);
    await expectWholeValley(page);

    await test.step('the clouds move by themselves, until the button stops them and starts them again', async () => {
      const lookOf = () =>
        canvasOf(page).evaluate((canvas: HTMLCanvasElement) => {
          const { drift, layers } = (window as unknown as WatchedWindow).watched;
          return { drift, cost: `${layers} layers, ${canvas.width} pixels` };
        });
      const expectDrift = (least: number) => expect.poll(async () => (await lookOf()).drift).toBeGreaterThan(least);
      await expectDrift(0);
      await button(page, pause).click();
      await stop(page);
      await expect(async () => {
        const [before, photo] = [await lookOf(), await photograph(page, 'canvas.map')];
        await button(page, move).click();
        await expectDrift(before.drift + 0.005);
        await button(page, pause).click();
        await stop(page);
        // A slow machine may draw less from then on, which changes the picture too.
        expect((await lookOf()).cost).toBe(before.cost);
        expect(await differentPixels(photo, await photograph(page, 'canvas.map'))).toBeGreaterThan(5000);
      }).toPass({ timeout: 3 * patience });
    });

    await paint(page, false);
    const at = (across: number, down: number): ScreenPoint => [width / 2 + across, height / 3 + down];
    const act = async (from: ScreenPoint[], to: ScreenPoint[]) => {
      const [one, [spot]] = [cameraOf(await matrixOf(page)), await spotsOf(page, [places[0]!])];
      await slide(page, from, to);
      await stop(page);
      const [other, [next]] = [cameraOf(await matrixOf(page)), await spotsOf(page, [places[0]!])];
      return { turned: other.turn - one.turn, tilted: other.tilt - one.tilt, moved: wayBetween(spot!, next!) };
    };

    await test.step('two fingers turn and tilt the model, one moves it, and the camera stays above the clouds', async () => {
      const around = await act([at(-80, 0), at(80, 0)], [at(-66, -45), at(66, 45)]);
      expect(around.turned, 'turned').toBeGreaterThan(0.35);
      const lower = await act([at(-40, 100), at(40, 100)], [at(-40, 40), at(40, 40)]);
      expect(lower.tilted, 'tilted').toBeLessThan(-0.15);
      const aside = await act([at(-40, 0)], [at(20, 30)]);
      expect(aside.moved, 'moved').toBeGreaterThan(40);
      expect([aside.turned, aside.tilted].map((value) => Math.abs(value) < 0.001)).toStrictEqual([true, true]);
      await expectAboveClouds(page);

      // As close and as low as it goes over a town, while the clouds rise from below it to the very top.
      await setTop(page, 300);
      await slide(page, await spotsOf(page, [places[0]!]), [at(0, 0)], 1);
      for (let time = 0; time < 2; time++) await act([at(-10, 0), at(10, 0)], [at(-180, 0), at(180, 0)]);
      await act([at(-40, 200), at(40, 200)], [at(-40, -200), at(40, -200)]);
      await framesOf(page);
      await setTop(page, 4800);
      const frames = await expectAboveClouds(page, 19);
      expect(new Set(frames.map(({ top }) => top)).size, 'different cloud tops on the way').toBeGreaterThan(4);
      expect(frames.at(-1)!.top).toBeCloseTo(4800 * metre, 3);
      // The camera must not go down before them either.
      await setTop(page, 300);
      await expectAboveClouds(page, 19);
    });

    await test.step('from straight above, the ground of a place shows just above the clouds and is covered under them', async () => {
      // Places where another ground would be far off: too low, too high, or drawn from fewer cells. A release can lose some.
      const names = ['Aiguille Noire de Peuterey', 'Cheney', 'Pointe Yolande'];
      const some = places.filter(({ name }) => names.includes(name));
      expect(some.length).toBeGreaterThan(0);
      await act([at(-40, -200), at(40, -200)], [at(-40, 200), at(40, 200)]);
      for (const place of some) {
        for (const [top, isShown] of [[Math.floor((place.metres - 5) / 10) * 10, true], [Math.ceil((place.metres + 60) / 10) * 10, false]] as const) {
          await paint(page, false);
          await setTop(page, top);
          await bringUnderPanel(page, place);
          await paint(page, true);
          // The first frame that is painted.
          await act([at(0, 0)], [at(8, 0)]);
          expect.soft(await showsGround(page, place), `the ground of ${place.name}, ${place.metres} m, at ${top} m`).toBe(isShown);
        }
      }
    });

    await test.step('the clouds are the same after the browser dropped the map', async () => {
      const before = await photographAtRest(page);
      const lose = await canvasOf(page).evaluateHandle(
        (canvas: HTMLCanvasElement) => canvas.getContext('webgl2')!.getExtension('WEBGL_lose_context')!,
      );
      await lose.evaluate((extension) => extension.loseContext());
      await expect(canvasOf(page)).toHaveCSS('opacity', '0');
      await lose.evaluate((extension) => extension.restoreContext());
      await expectMap(page);
      await expectPicture(page, before);
    });

    await test.step('a frame comes 60 times a second, at once after a change, and with less in it when frames are slow', async () => {
      // Opened again, or a slow machine that runs this test may draw less already.
      await page.reload();
      await expectMap(page);
      await paint(page, false);
      const seen = await page.evaluate(async (metre) => {
        const { watched } = window as unknown as WatchedWindow;
        const canvas = document.querySelector<HTMLCanvasElement>('canvas.map')!;
        const slider = document.querySelector<HTMLInputElement>('.cloud-top input')!;
        const setTop = (top: number) => {
          slider.value = `${top}`;
          slider.dispatchEvent(new Event('input', { bubbles: true }));
        };
        const pauseOrMove = async () => {
          document.querySelector<HTMLButtonElement>('.cloud-top button')!.click();
          // The button changes only then.
          await new Promise((resume) => setTimeout(resume));
        };
        const change = () =>
          canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: 20, clientX: 200, clientY: 200, cancelable: true }));
        watched.takeClock();

        // A screen of 120 Hz, after what the page still had to do.
        for (let frame = 0; frame < 20; frame++) watched.tick(1000 / 120);
        // Finding room for the names takes long, and begins with a look at how large their layer is.
        const layer = document.querySelector('.map-labels')!;
        let arranged = 0;
        layer.getBoundingClientRect = () => {
          arranged++;
          return Element.prototype.getBoundingClientRect.call(layer);
        };
        const { drift } = watched;
        let second = 0;
        for (let frame = 0; frame < 120; frame++) if (watched.tick(1000 / 120)) second++;
        const arrangedInSecond = arranged;
        const driftInSecond = watched.drift - drift;
        for (let frame = 0; frame < 9 && !watched.tick(1000 / 120); frame++);
        const isEarly = watched.tick(1);
        change();
        const isAtOnce = watched.tick(1);
        const isArrangedForChange = arranged > arrangedInSecond;

        // The clouds rise after a second in which nothing moved.
        await pauseOrMove();
        for (let frame = 0; frame < 3; frame++) watched.tick(1000 / 60);
        const isStill = !watched.tick(1000);
        watched.frames.length = 0;
        const paused = watched.drift;
        setTop(4800);
        for (let frame = 0; frame < 90; frame++) watched.tick(1000 / 60);
        const driftInPause = watched.drift - paused;
        const tops = watched.frames.map(({ top }) => top);
        const steps = tops.slice(1).map((top, at) => top - tops[at]!);
        const largest = Math.max(...steps) / (tops.at(-1)! - tops[0]!);

        // One frame comes late, as after a look at another tab.
        setTop(300);
        for (const passed of [17, 17, 1000]) watched.tick(passed);
        watched.frames.length = 0;
        watched.tick(17);
        const afterLong = (4800 - watched.frames[0]!.top / metre) / 4500;
        for (let frame = 0; frame < 90; frame++) watched.tick(1000 / 60);
        await pauseOrMove();

        // On a slow phone a frame that is drawn takes long, and one that is not comes soon.
        const { layers } = watched;
        const looks = [{ layers, sharpness: 2 }];
        let isDrawn = true;
        let rests = 0;
        let isChangeDrawn: boolean | undefined;
        let gliding = 0;
        for (let frame = 0; frame < 1500 && looks.at(-1)!.sharpness === 2; frame++) {
          const wasDrawn = isDrawn;
          isDrawn = watched.tick(wasDrawn ? 60 : 17);
          if (!isDrawn && wasDrawn && ++rests === 1) {
            change();
            isDrawn = isChangeDrawn = watched.tick(17);
            // The next rest would come while the clouds rise.
            for (let slow = 0; slow < 30; slow++) watched.tick(60);
            setTop(4800);
            for (let slow = 0; slow < 16; slow++) if (watched.tick(60)) gliding++;
          }
          const look = { layers: watched.layers, sharpness: canvas.width / canvas.clientWidth };
          if (JSON.stringify(look) !== JSON.stringify(looks.at(-1))) looks.push(look);
        }
        return {
          second, arrangedInSecond, isArrangedForChange, driftInSecond, isEarly, isAtOnce, isStill, driftInPause, largest, afterLong, isChangeDrawn, gliding, looks,
        };
      }, metre);
      expect.soft(seen.second, 'frames in a second').toBeGreaterThan(55);
      expect.soft(seen.second, 'frames in a second').toBeLessThanOrEqual(61);
      expect.soft(seen.arrangedInSecond, 'new looks for room for the names while only the clouds move').toBe(0);
      expect.soft(seen.isArrangedForChange, 'a new look after a change').toBe(true);
      // In ten minutes the clouds are again as at first where the page opens on a wide window, and as fast to the eye here.
      const wanted = starts.small.view.distance / starts.wide.view.distance / 600;
      expect.soft(seen.driftInSecond / wanted, 'speed of the clouds').toBeGreaterThan(0.9);
      expect.soft(seen.driftInSecond / wanted, 'speed of the clouds').toBeLessThan(1.1);
      expect.soft(seen.isEarly, 'a frame that is not due').toBe(false);
      expect.soft(seen.isAtOnce, 'a frame after a change').toBe(true);
      expect.soft(seen.isStill, 'still when paused').toBe(true);
      expect.soft(seen.driftInPause, 'way of the paused clouds while they rise').toBe(0);
      expect.soft(seen.largest, 'largest step of the rising clouds, as a share of the way').toBeLessThan(0.2);
      expect.soft(seen.afterLong, 'the way that the clouds sank by a late frame').toBeLessThan(0.8);
      expect.soft(seen.isChangeDrawn, 'a change while the clouds rest').toBe(true);
      expect.soft(seen.gliding, 'of 16 frames while the clouds rise').toBe(16);
      expect.soft(seen.looks).toStrictEqual([
        { layers: 6, sharpness: 2 },
        { layers: 4, sharpness: 2 },
        { layers: 4, sharpness: 1.5 },
      ]);
    });
  });
});
