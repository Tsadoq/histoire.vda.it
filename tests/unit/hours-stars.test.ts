import { afterEach, expect, test, vi } from 'vitest';
import { inSky, momentOf } from '../../src/hours/sun';
import type { Place } from '../../src/hours/types';

const aosta = { latitude: 45.737, longitude: 7.315 } as Place;
const evening = momentOf('2026-12-21', 20 * 60);
/** Right ascension and declination, in degrees. */
const polaris = [37.955, 89.264] as const;
const sirius = [101.287, -16.716] as const;
const regulus = [152.093, 11.967] as const;

/** When a star that rises in the east is due south, within the ten hours from the evening on. */
function dueSouth(star: readonly [number, number]) {
  let [from, to] = [evening, evening + 10 * 3_600_000];
  while (to - from > 1000) {
    const middle = (from + to) / 2;
    if (inSky(middle, aosta, ...star).bearing < 180) from = middle;
    else to = middle;
  }
  return to;
}

test('the stars stand right over Aosta on the evening of 21 December 2026', () => {
  const north = inSky(evening, aosta, ...polaris);
  expect(Math.abs(((north.bearing + 180) % 360) - 180)).toBeLessThan(1);
  expect(north.angle).toBeGreaterThan(46);
  expect(north.angle).toBeLessThan(47);

  const night = dueSouth(sirius);
  // Sirius is due south at local midnight around New Year, ten days earlier about 40 minutes later: 1:13 in Rome.
  expect(Math.abs(night - momentOf('2026-12-22', 73))).toBeLessThan(2 * 60_000);
  expect(inSky(night, aosta, ...sirius).bearing).toBeCloseTo(180, 1);
  const { bearing } = inSky(night, aosta, ...regulus);
  expect(bearing).toBeGreaterThan(111);
  expect(bearing).toBeLessThan(112);
});

/** A canvas that keeps the discs that are filled on it. */
function canvas() {
  const discs: { x: number; y: number; radius: number; turn: number; alpha: number; colour: string }[] = [];
  const saved: { fillStyle: string; globalAlpha: number }[] = [];
  let path: { x: number; y: number; radius: number; turn: number }[] = [];
  const context = {
    fillStyle: '#000',
    globalAlpha: 1,
    save: () => saved.push({ fillStyle: context.fillStyle, globalAlpha: context.globalAlpha }),
    restore: () => Object.assign(context, saved.pop()),
    beginPath: () => (path = []),
    arc: (x: number, y: number, radius: number, from: number, to: number) => path.push({ x, y, radius, turn: to - from }),
    fill: () => discs.push(...path.map((disc) => ({ ...disc, alpha: context.globalAlpha, colour: context.fillStyle }))),
  };
  return { context, discs };
}

const toX = (bearing: number) => bearing * 10;
const toY = (angle: number) => 1000 - angle * 10;
/** When Sirius stands in the south: Altair has set. */
const night = momentOf('2026-12-22', 73);
const altair = [297.696, 8.868] as const;
/** As the file has them: right ascension, declination and magnitude. A faint star beside Regulus comes last. */
const file = [...sirius, -1.46, ...regulus, 1.4, ...polaris, 1.98, ...altair, 0.76, 152.5, 12, 5];

/** `drawStars` as on a page that has not asked for the file yet. */
async function opened(fetch: () => Promise<unknown>) {
  const asked = vi.fn(fetch);
  vi.stubGlobal('fetch', asked);
  vi.resetModules();
  const { drawStars } = await import('../../src/hours/stars');
  const draw = (redraw: () => void, strength = 1) => {
    const drawn = canvas();
    drawStars(drawn.context as unknown as CanvasRenderingContext2D, night, aosta, toX, toY, strength, redraw);
    return drawn;
  };
  return { asked, draw };
}

/** Lets what waits for the file run, also while the timers are replaced. */
const settled = () => new Promise((resolve) => setImmediate(resolve));
const served = async () => new Response(JSON.stringify(file));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('the file is asked for once, and the drawing that asked is made again when it is there', async () => {
  const { asked, draw } = await opened(served);
  const [first, last] = [vi.fn(), vi.fn()];
  expect(asked).not.toHaveBeenCalled();
  expect(draw(first).discs).toEqual([]);
  expect(draw(last).discs).toEqual([]);
  await settled();
  expect(asked).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('stars.json'));
  expect(first).toHaveBeenCalledOnce();
  expect(last).not.toHaveBeenCalled();
});

test('the stars that are up are white discs at their places, brighter ones larger, as strong as asked', async () => {
  const { draw } = await opened(served);
  draw(() => {});
  await settled();
  const { context, discs } = draw(() => {});

  // Without Altair, which is down.
  const above: (readonly [number, number])[] = [sirius, regulus, polaris, [152.5, 12]];
  const up = above.map((star) => inSky(night, aosta, ...star));
  expect(discs.map(({ x, y }) => [x, y])).toEqual(up.map(({ bearing, angle }) => [toX(bearing), toY(angle)]));
  const [bright, middle, , faint] = discs;
  expect(bright!.radius).toBeGreaterThan(middle!.radius);
  expect(middle!.radius).toBeGreaterThan(faint!.radius);
  expect(bright!.alpha).toBe(1);
  expect(middle!.alpha).toBeLessThan(bright!.alpha);
  expect(faint!.alpha).toBeLessThan(middle!.alpha);
  for (const { radius, turn, alpha, colour } of discs) {
    expect(turn).toBeGreaterThanOrEqual(2 * Math.PI);
    // A point of light: neither lost nor a disc like the sun.
    expect(radius).toBeGreaterThan(0.5);
    expect(radius).toBeLessThan(3);
    expect(alpha).toBeGreaterThan(0.2);
    expect(colour).toBe('#fff');
  }
  // What is drawn afterwards is not changed.
  expect(context).toMatchObject({ fillStyle: '#000', globalAlpha: 1 });

  const half = draw(() => {}, 0.5).discs;
  expect(half.map(({ alpha }) => alpha)).toEqual(discs.map(({ alpha }) => alpha / 2));
});

test.each([
  ['the connection fails', () => Promise.reject(new TypeError('Failed to fetch'))],
  ['the server answers with a page', async () => new Response('<!doctype html>', { status: 404 })],
])('when %s, the night has no stars, and a drawing 10 seconds later asks again', async (_, failed) => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] });
  // A failure that nobody takes up would fail the run.
  let tries = 0;
  const { asked, draw } = await opened(() => (tries++ ? served() : failed()));
  const redraw = vi.fn();
  draw(redraw);
  await settled();
  expect(draw(redraw).discs).toEqual([]);
  await vi.advanceTimersByTimeAsync(9_900);
  draw(redraw);
  expect(asked).toHaveBeenCalledOnce();
  expect(redraw).not.toHaveBeenCalled();

  await vi.advanceTimersByTimeAsync(200);
  draw(redraw);
  expect(asked).toHaveBeenCalledTimes(2);
  await settled();
  expect(redraw).toHaveBeenCalledOnce();
  expect(draw(redraw).discs).not.toEqual([]);
});
