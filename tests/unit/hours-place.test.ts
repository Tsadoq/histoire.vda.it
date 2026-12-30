import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { bestMoment } from '../../src/hours/sun';
import type { Place } from '../../src/hours/types';

/** The module keeps what has loaded, so each test takes it anew. */
let module: typeof import('../../src/hours/place');

/** What the stand-ins for the network and the browser's picture do with the file whose address has `of`. */
let fault: { of: '.json' | '.webp' | 'blob:'; how: 'hangs' | 'answers 500' | 'is broken' } | undefined;
const has = (address: string, how: string) => fault?.how === how && address.includes(fault.of);

const asked = vi.fn((address: string, { signal }: { signal: AbortSignal }) => {
  if (has(address, 'hangs')) {
    return new Promise<Response>((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
  }
  return Promise.resolve(new Response('{ "id": "aosta" }', { status: has(address, 'answers 500') ? 500 : 200 }));
});

class Picture {
  onload?: () => void;
  onerror?: () => void;
  set src(address: string) {
    if (has(address, 'hangs')) return;
    queueMicrotask(() => (has(address, 'is broken') ? this.onerror! : this.onload!)());
  }
  // A browser may refuse to decode ahead; the place loads all the same.
  decode = () => Promise.reject(new Error('Not now.'));
}

beforeEach(async () => {
  fault = undefined;
  asked.mockClear();
  vi.useFakeTimers();
  // The browser's own counts in real time.
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((after) => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(new DOMException('Too late.', 'TimeoutError')), after);
    return controller.signal;
  });
  vi.stubGlobal('fetch', asked);
  vi.stubGlobal('Image', Picture);
  vi.resetModules();
  module = await import('../../src/hours/place');
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test('a place is loaded once, and then has its picture', async () => {
  expect(() => module.pictureOf('aosta')).toThrow('aosta');
  const first = module.loadPlace('aosta');
  expect(module.loadPlace('aosta')).toBe(first);
  await expect(first).resolves.toEqual({ id: 'aosta' });
  expect(asked).toHaveBeenCalledTimes(2);
  expect(module.pictureOf('aosta')).toBeInstanceOf(Picture);
});

test.each(['.json', '.webp'] as const)('a %s that never comes fails after 20 seconds, and the next call asks anew', async (of) => {
  fault = { of, how: 'hangs' };
  let failed = false;
  module.loadPlace('aosta').catch(() => (failed = true));
  await vi.advanceTimersByTimeAsync(19_999);
  expect(failed).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  expect(failed).toBe(true);

  fault = undefined;
  await expect(module.loadPlace('aosta')).resolves.toEqual({ id: 'aosta' });
});

test.each([
  { of: '.json', how: 'answers 500' },
  { of: '.webp', how: 'answers 500' },
  { of: 'blob:', how: 'is broken' },
] as const)('a place whose $of $how fails, and the next call asks anew', async (given) => {
  fault = given;
  await expect(module.loadPlace('aosta')).rejects.toThrow('aosta');

  fault = undefined;
  await expect(module.loadPlace('aosta')).resolves.toEqual({ id: 'aosta' });
});

test.each([
  ['', 'aosta'],
  ['#lieu=saint-pierre', 'saint-pierre'],
  ['#lieu=nowhere', 'aosta'],
  ['#nom=pallusieux', 'aosta'],
])('the address "%s" names %s', (hash, id) => {
  vi.stubGlobal('location', { hash });
  expect(module.placeInAddress()).toBe(id);
});

test.each([
  { width: 760, note: undefined },
  { width: 761, note: { peak: 1, pauses: false } },
])('at $width pixels a place opens on the best moment of the year for its last hour peak', ({ width, note }) => {
  // Already 2027 in the Aosta Valley.
  vi.setSystemTime('2026-12-31T23:30:00Z');
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: width <= Number(/max-width: (\d+)px/.exec(query)?.[1]) }));
  const peak = { id: 'first', name: 'First', height: 3000, bearing: 130, angle: 10, hour: 10 };
  const place: Place = {
    id: 'aosta',
    latitude: 45.737,
    longitude: 7.315,
    hourPeaks: [peak, { ...peak, id: 'last', bearing: 160, angle: 16, hour: 11 }],
    others: [],
    horizon: [],
    top: 30,
  };

  expect(module.opening(place)).toEqual({ place, moment: bestMoment(place.hourPeaks[1]!, place, 2027), ...(note && { note }) });
});
