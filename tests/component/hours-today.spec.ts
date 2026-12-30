import { expect, test, type Page } from '@playwright/test';
import { clockText, dayOf, inSky, sunAt, sunText } from '../../src/hours/sun';
import type { Place } from '../../src/hours/types';
import it from '../../src/texts/it.json' with { type: 'json' };
import { getFrame, getState, openParts, setState, showStars } from './hours';

const aosta = { latitude: 45.7372, longitude: 7.3205 } as Place;
const beccaDiNona = { id: 'vda-00156', bearing: 147.66 } as const;

/** Ten bright stars: right ascension and declination in degrees, and magnitude. */
const stars = {
  Sirius: [101.287, -16.716, -1.46],
  Vega: [279.235, 38.784, 0.03],
  Capella: [79.172, 45.998, 0.08],
  Rigel: [78.634, -8.202, 0.13],
  Procyon: [114.825, 5.225, 0.34],
  Betelgeuse: [88.793, 7.407, 0.42],
  Aldebaran: [68.98, 16.509, 0.86],
  Pollux: [116.329, 28.026, 1.14],
  Regulus: [152.093, 11.967, 1.4],
  Polaris: [37.955, 89.264, 1.98],
} as const;

/** The points of the canvas of the stars that have colour. */
const drawn = (page: Page) =>
  page.locator('canvas.stars').evaluate((canvas: HTMLCanvasElement) => {
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
    const points: { x: number; y: number; alpha: number }[] = [];
    for (let at = 3; at < data.length; at += 4) {
      if (!data[at]) continue;
      const pixel = (at - 3) / 4;
      points.push({ x: (pixel % canvas.width) + 0.5, y: Math.floor(pixel / canvas.width) + 0.5, alpha: data[at]! });
    }
    return points;
  });

const light = async (page: Page) => (await drawn(page)).reduce((sum, { alpha }) => sum + alpha, 0);

/** Where the stars that are up and on the screen belong, by their names. */
async function places(page: Page) {
  const { moment } = await getState(page);
  const { width, height, centre, horizon, pixelsPerDegree } = await getFrame(page);
  return new Map(
    Object.entries(stars).flatMap(([name, [rightAscension, declination]]) => {
      const { bearing, angle } = inSky(moment, aosta, rightAscension, declination);
      const [x, y] = [width / 2 + (bearing - centre) * pixelsPerDegree, horizon - angle * pixelsPerDegree];
      const isSeen = angle > 0 && x > 5 && x < width - 5 && y > 5 && y < height - 5;
      return isSeen ? [[name, { x, y }] as const] : [];
    }),
  );
}

const distance = (from: { x: number; y: number }, to: { x: number; y: number }) => Math.hypot(from.x - to.x, from.y - to.y);

test.use({ timezoneId: 'America/New_York' });

test('on an evening in December "today" shows the night with its stars, and leads to the sun at Becca di Nona', async ({
  page,
}) => {
  await page.clock.install({ time: new Date('2026-12-21T18:59:30Z') });
  const asked: string[] = [];
  page.on('request', (request) => request.url().endsWith('/stars.json') && asked.push(request.url()));
  await page.route('**/stage/stars.json', (route) => route.fulfill({ json: Object.values(stars).flat() }));
  // A summer day, with the view turned and the day playing.
  await openParts(page, ['TodayButton', 'WayOut'], {
    state: { moment: Date.parse('2026-06-21T10:00:00Z'), facing: 100, playing: true },
  });
  const today = page.getByRole('button', { name: it.hours.today.button, exact: true });
  const wayOut = page.getByRole('button', {
    name: it.hours.today.wayOut.replace('{peak}', it.hours.peaksInSentence[beccaDiNona.id]),
  });
  await expect(today).toHaveAttribute('aria-pressed', 'false');
  await expect(wayOut).toBeHidden();

  // 20:00 in Rome, 14:00 where the browser is. The clock stands still: no later step may set right what the click set.
  await page.clock.pauseAt(new Date('2026-12-21T19:00:30Z'));
  await today.click();
  await expect.poll(async () => clockText((await getState(page)).moment)).toBe('20:00');
  const now = await getState(page);
  expect(dayOf(now.moment)).toBe('2026-12-21');
  expect(now).toMatchObject({ live: true, playing: false });
  expect(now.facing).toBeUndefined();
  await expect(today).toHaveAttribute('aria-pressed', 'true');
  await expect(wayOut).toBeInViewport();
  expect(asked).toEqual([]);

  // To the east, where the winter stars rise.
  await setState(page, { facing: 105 });
  await showStars(page);
  await expect.poll(async () => (await drawn(page)).length).toBeGreaterThan(0);
  expect(asked).toHaveLength(1);
  const seen = await places(page);
  expect([...seen.keys()]).toEqual(expect.arrayContaining(['Rigel', 'Procyon', 'Betelgeuse', 'Aldebaran', 'Pollux']));
  const points = await drawn(page);
  for (const [name, place] of seen) expect(points.some((point) => distance(point, place) < 1.5), name).toBe(true);
  // Nothing else, neither Sirius, which has not risen yet.
  expect(points.filter((point) => [...seen.values()].every((place) => distance(point, place) > 4.5))).toEqual([]);

  // Fainter while the sky is still bright.
  const full = await light(page);
  await showStars(page, 0.5);
  expect(await light(page)).toBeLessThan(0.75 * full);
  expect(await light(page)).toBeGreaterThan(0);
  await showStars(page, 0);
  expect(await light(page)).toBe(0);

  // "Today" moves on when the minute turns, and leaves the view where the visitor turned it.
  await page.clock.runFor(31_000);
  await expect.poll(async () => clockText((await getState(page)).moment)).toBe('20:01');
  expect(await getState(page)).toMatchObject({ live: true, facing: 105 });

  await wayOut.click({ trial: true, timeout: 5000 });
  await wayOut.focus();
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await getState(page)).live).toBe(false);
  const there = await getState(page);
  expect(dayOf(there.moment)).toBe('2026-12-21');
  expect(sunAt(there.moment, aosta).bearing).toBeCloseTo(beccaDiNona.bearing, 1);
  expect(sunText(sunAt(there.moment, aosta).sunTime)).toBe('9:42');
  expect(there.facing).toBeUndefined();
  // The sun is up there. The focus does not fall back to the start of the page with the button that goes.
  await expect(wayOut).toBeHidden();
  await expect(page.locator('.way-out:focus-within')).toHaveCount(1);
  await page.clock.runFor(60_000);
  expect((await getState(page)).moment).toBe(there.moment);

  // Also without "today", from sunset on: the sun sets at 16:43, and is half a degree under or above three minutes off.
  await setState(page, { moment: Date.parse('2026-12-21T15:46:00Z') });
  await expect(wayOut).toBeVisible();
  await setState(page, { moment: Date.parse('2026-12-21T15:40:00Z') });
  await expect(wayOut).toBeHidden();

  // Later that night Sirius stands in the south: the brightest star is larger than a fainter one.
  await setState(page, { moment: Date.parse('2026-12-22T00:13:00Z'), facing: 145 });
  await showStars(page);
  const [later, night] = [await places(page), await drawn(page)];
  const size = (name: string) => {
    const own = night.filter((point) => distance(point, later.get(name)!) < 5);
    const strongest = Math.max(...own.map(({ alpha }) => alpha));
    return own.filter(({ alpha }) => alpha > strongest / 2).length;
  };
  expect(size('Sirius')).toBeGreaterThan(1.5 * size('Regulus'));
  expect(asked).toHaveLength(1);
});
