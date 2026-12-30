import { readFileSync } from 'node:fs';
import { afterEach, expect, test, vi } from 'vitest';
import {
  bestMoment,
  clockText,
  dayOf,
  horizonAt,
  inSentence,
  isExact,
  isInLine,
  isLit,
  momentOf,
  readDay,
  sunAt,
  sunText,
  within,
} from '../../src/hours/sun';
import type { Place, PlaceId } from '../../src/hours/types';

/** A place as the page loads it, with its real horizon. */
const load = (id: PlaceId) =>
  JSON.parse(readFileSync(new URL(`../../public/data/hours/${id}.json`, import.meta.url), 'utf8')) as Place;

const aosta = load('aosta');
const chatillon = load('chatillon');
const saintPierre = load('saint-pierre');
const saintVincent = load('saint-vincent');
const pallusieux = load('pallusieux');

const minute = 60_000;

const [montEmilius, beccaDiNona, barbeston, grivola] = ['vda-01160', 'vda-00156', 'vda-00124', 'vda-00174'];

/** Every day of 2026 at a place, read once for all tests. */
const years = new Map<Place, ReturnType<typeof readDay>[]>();
function yearOf(place: Place) {
  let year = years.get(place);
  if (!year) {
    year = Array.from({ length: 365 }, (_, at) =>
      readDay(new Date(Date.UTC(2026, 0, 1 + at)).toISOString().slice(0, 10), place),
    );
    years.set(place, year);
  }
  return year;
}

/** Within so many minutes of a clock time, given with its offset from UTC. */
function expectNear(moment: number, expected: string, minutes: number) {
  const difference = (moment - Date.parse(expected)) / minute;
  expect(Math.abs(difference), `${new Date(moment).toISOString()} instead of ${expected}`).toBeLessThanOrEqual(minutes);
}

afterEach(() => vi.unstubAllEnvs());

/*
 * Read on 2026-12-30 from NOAA's solar calculator, https://gml.noaa.gov/grad/solcalc/, with the latitude and longitude
 * of the place, the time zone "Europe/Rome", and the date and clock time of the row. From its boxes: "Az/El", and
 * "Equation of time" in minutes. Its height includes refraction, which is below 0.07 degrees above 15 degrees.
 */
const noaa: [place: Place, clock: string, bearing: number, height: number, equationOfTime: number][] = [
  [aosta, '2026-01-15T12:00+01:00', 169.87, 22.61, -9.39], // 45.7372, 7.3205
  [chatillon, '2026-03-20T10:00+01:00', 131.29, 32.65, -7.47], // 45.748858, 7.613516
  [saintVincent, '2026-05-01T16:30+02:00', 246.7, 41.06, 2.91], // 45.750386, 7.647884
  [saintPierre, '2026-06-21T09:00+02:00', 87.71, 31.53, -1.78], // 45.708609, 7.229251
  [pallusieux, '2026-09-10T17:00+02:00', 244.74, 28.74, 3.04], // 45.770812, 6.985784
  [aosta, '2026-11-05T11:00+01:00', 160.02, 26.3, 16.46], // 45.7372, 7.3205
];

test('the sun is where NOAA has it, at six moments over the year', () => {
  for (const [place, clock, bearing, height, equationOfTime] of noaa) {
    const sun = sunAt(Date.parse(clock), place);
    expect(Math.abs(sun.bearing - bearing), `bearing at ${clock}`).toBeLessThanOrEqual(0.1);
    expect(Math.abs(sun.angle - height), `height at ${clock}`).toBeLessThanOrEqual(0.1);

    // The sun time, as NOAA's calculator puts it together: the time in UTC, four minutes for each degree east, and
    // the equation of time.
    const utc = new Date(clock);
    const sundial = (utc.getUTCHours() * 60 + utc.getUTCMinutes() + 4 * place.longitude + equationOfTime) / 60;
    expect(Math.abs(sun.sunTime - sundial) * 60, `sun time at ${clock}, in minutes`).toBeLessThanOrEqual(0.1);
  }
});

test('sunText writes a sun time in hours and minutes, to the nearest minute', () => {
  expect([9.7, 12, 11.728, 23.999].map(sunText)).toEqual(['9:42', '12:00', '11:44', '0:00']);
});

test('isExact takes the hour in a name as right less than 0.026 hours before or after it', () => {
  expect(isExact(11, 11)).toBe(true);
  for (const side of [-1, 1]) {
    expect(isExact(11 + side * 0.0259, 11), `inside, side ${side}`).toBe(true);
    expect(isExact(11 + side * 0.0261, 11), `outside, side ${side}`).toBe(false);
  }
  // The limit itself is outside.
  expect(isExact(0.026, 0)).toBe(false);
});

test('inSentence writes a time in French with an h between no-break spaces, and leaves it as it is in the other languages', () => {
  expect((['fr', 'it', 'en'] as const).map((language) => inSentence(language, '9:42'))).toEqual(['9\u00a0h\u00a042', '9:42', '9:42']);
});

test('within keeps a number between two limits', () => {
  expect([-1, 0, 3, 5, 6].map((value) => within(value, 0, 5))).toEqual([0, 0, 3, 5, 5]);
});

test('isLit is true once the sun stands over the mountains, not on their edge', () => {
  // Mountains of 10 degrees all around.
  const place = { ...aosta, horizon: aosta.horizon.map(() => 1000) };
  expect([9.9, 10, 10.1].map((angle) => isLit({ bearing: 180, angle, sunTime: 12 }, place))).toEqual([false, false, true]);
});

test('isInLine is true less than 0.6 degrees to either side of a peak, while the sun is up', () => {
  const at = (aside: number, angle = 5) =>
    isInLine({ bearing: 150 + aside, angle, sunTime: 11 }, { ...aosta.hourPeaks[0]!, bearing: 150 });
  expect([-0.61, -0.59, 0, 0.59, 0.61].map((aside) => at(aside))).toEqual([false, true, true, true, false]);
  // The limit itself is outside.
  expect(isInLine({ bearing: 0.6, angle: 5, sunTime: 0 }, { ...aosta.hourPeaks[0]!, bearing: 0 })).toBe(false);
  // Also behind the mountains, but not under the horizon.
  expect([-1, 0, 0.1].map((angle) => at(0, angle))).toEqual([false, false, true]);
});

test('the best days of three peaks fall in the expected weeks, with the sun above each at its sun time', () => {
  // The id of the peak, the sun time, and the days on which it may fall, as month and day.
  const cases: [place: Place, peak: string, sunTime: number, days: [string, string][]][] = [
    [
      aosta,
      beccaDiNona!,
      11,
      [
        ['05-29', '06-05'],
        ['07-08', '07-14'],
      ],
    ],
    [chatillon, barbeston!, 12 + 22 / 60, [['06-01', '06-30']]],
    [saintPierre, grivola!, 11 + 44 / 60, [['06-01', '06-30']]],
  ];
  for (const year of [2026, 2027]) {
    for (const [place, id, sunTime, days] of cases) {
      const peak = place.hourPeaks.find((each) => each.id === id)!;
      const moment = bestMoment(peak, place, year);
      const day = dayOf(moment);
      const sun = sunAt(moment, place);
      const about = `${peak.name} in ${year}: ${day}`;

      expect(day.slice(0, 4), about).toBe(String(year));
      expect(
        days.some(([from, to]) => day.slice(5) >= from && day.slice(5) <= to),
        about,
      ).toBe(true);
      expect(Math.abs(sun.sunTime - sunTime) * 60, `${about}, sun time in minutes`).toBeLessThanOrEqual(2);
      expect(Math.abs(sun.bearing - peak.bearing), about).toBeLessThanOrEqual(0.1);
      expect(sun.angle, about).toBeGreaterThan(peak.angle);
    }
  }

  const nona = aosta.hourPeaks.find((each) => each.id === beccaDiNona)!;
  // A day with the sun behind the peak loses against one with the sun above it, however close its time is: on the
  // best days above, the sun passes at about 63.3 degrees.
  const higher = { ...nona, angle: 64 };
  expect(sunAt(bestMoment(higher, aosta, 2026), aosta).angle).toBeGreaterThan(64);
  // With no day above the peak, the closest hour still counts.
  const tooHigh = { ...nona, angle: 90 };
  expect(sunAt(bestMoment(tooHigh, aosta, 2026), aosta).sunTime).toBeCloseTo(11, 1);
});

test('no day of the year passes closer to the hour than the best one, at the moment of that passage', { timeout: 60_000 }, () => {
  /** The chosen moment is that day's passage, and no passage above the peak lies closer to the peak's hour. */
  function check(place: Place, number: number, hour: number) {
    const peak = { ...place.hourPeaks[number]!, hour };
    const moment = bestMoment(peak, place, 2026);
    const about = `${peak.name} at ${hour}: ${dayOf(moment)}`;
    const passages = yearOf(place).map((read) => read.passages[number]!);
    const chosen = passages.find((passage) => dayOf(passage.moment) === dayOf(moment));
    expect(chosen, about).toBeDefined();
    expect(moment, about).toBe(chosen!.moment);
    expect(chosen!.above, about).toBe(true);
    const closest = Math.min(...passages.filter((each) => each.above).map((each) => Math.abs(each.sunTime - hour)));
    expect(Math.abs(chosen!.sunTime - hour), about).toBeLessThanOrEqual(closest);
  }

  for (const place of [aosta, chatillon, saintVincent, saintPierre, pallusieux]) {
    for (const [number, peak] of place.hourPeaks.entries()) {
      check(place, number, peak.hour);
      // The page opens in the current year, so another year has to hold too.
      const moment = bestMoment(peak, place, 2027);
      expect(moment, `${peak.name} in 2027`).toBe(readDay(dayOf(moment), place).passages[number]!.moment);
    }
  }

  // Hours that the sun has on a day of winter, of spring, of late summer and of autumn: a search that leaves out a part
  // of the year finds only a day half a year away, or across the solstice, which is some seconds further off.
  expect(saintPierre.hourPeaks[0]!.id).toBe(grivola);
  const hourOn = (day: string) => readDay(day, saintPierre).passages[0]!.sunTime;
  for (const day of ['2026-01-20', '2026-03-30', '2026-09-15', '2026-11-12']) check(saintPierre, 0, hourOn(day));
  // The year ends on 31 December, also when the next day comes closer.
  check(saintPierre, 0, hourOn('2027-01-01'));
});

test('a day’s highest sun follows from latitude and declination, and its path has a point every four minutes', () => {
  const radian = Math.PI / 180;
  // The direction of a point of the sky, to measure the angle between two.
  const towards = ([bearing, angle]: [number, number]) => [
    Math.cos(angle * radian) * Math.sin(bearing * radian),
    Math.cos(angle * radian) * Math.cos(bearing * radian),
    Math.sin(angle * radian),
  ];
  // The declinations of the sun at the solstices; NOAA's calculator gives 23.44 on 21 June.
  for (const [day, offset, declination] of [
    ['2026-06-21', '+02:00', 23.44],
    ['2026-12-21', '+01:00', -23.44],
  ] as const) {
    const { highest, path } = readDay(day, aosta);
    // At noon the sun stands as high as the equator does there, plus its declination.
    expect(highest, day).toBeCloseTo(90 - aosta.latitude + declination, 1);

    // The path goes from just before sunrise to just after sunset, from 3 degrees under a flat horizon.
    for (const [, angle] of path) expect(angle, day).toBeGreaterThan(-3);
    expect(path[0]![1], day).toBeLessThan(-2.2);
    expect(path.at(-1)![1], day).toBeLessThan(-2.2);
    // One point every four minutes: the sky turns by one degree, on a circle that is smaller away from the equator.
    for (let at = 1; at < path.length; at++) {
      const [before, after] = [towards(path[at - 1]!), towards(path[at]!)];
      const cosine = before.reduce((sum, value, axis) => sum + value * after[axis]!, 0);
      expect(Math.acos(cosine) / radian, `${day}, point ${at}`).toBeCloseTo(Math.cos(declination * radian), 2);
      expect(path[at]![0], `${day}, point ${at}`).toBeGreaterThan(path[at - 1]![0]);
    }
    const noon = sunAt(Date.parse(`${day}T12:00${offset}`), aosta);
    expect(path, day).toContainEqual([noon.bearing, noon.angle]);
  }
});

test('mountains hide the sun', { timeout: 60_000 }, () => {
  const december = readDay('2026-12-21', aosta);
  expect(december.light).toHaveLength(1);
  expectNear(december.light[0]![0], '2026-12-21T11:02+01:00', 2);
  expectNear(december.light[0]![1], '2026-12-21T15:48+01:00', 2);
  expect(readDay('2026-12-21', aosta)).toBe(december);

  const june = readDay('2026-06-21', aosta);
  expect(june.light).toHaveLength(1);
  expectNear(june.light[0]![0], '2026-06-21T06:45+02:00', 2);
  expectNear(june.light[0]![1], '2026-06-21T19:41+02:00', 2);

  expect(readDay('2026-12-21', chatillon).light).toHaveLength(3);

  // Every stretch of light lasts some time and ends before the next one, on every day of the year at every place.
  for (const place of [aosta, chatillon, saintVincent, saintPierre, pallusieux]) {
    for (const { day, light } of yearOf(place)) {
      for (const [number, [from, to]] of light.entries()) {
        expect(to, `${place.id} on ${day}`).toBeGreaterThan(from);
        if (number) expect(from, `${place.id} on ${day}`).toBeGreaterThan(light[number - 1]![1]);
      }
    }
  }
  // The sun shows for one minute between two summits.
  const [glimpse] = readDay('2026-10-13', aosta).light;
  expectNear(glimpse![0], '2026-10-13T08:35+02:00', 1);
  expect(glimpse![1] - glimpse![0]).toBeGreaterThan(0);
  expect(glimpse![1] - glimpse![0]).toBeLessThanOrEqual(2 * minute);

  // The sun passes behind Becca di Nona in December and above it in June.
  expect(aosta.hourPeaks.map((peak) => peak.id)).toEqual([montEmilius, beccaDiNona]);
  expect(december.passages[1]!.above).toBe(false);
  expect(june.passages[1]!.above).toBe(true);
  for (const read of [december, june]) {
    for (const [number, peak] of aosta.hourPeaks.entries()) {
      const passage = read.passages[number]!;
      const sun = sunAt(passage.moment, aosta);
      expect(dayOf(passage.moment)).toBe(read.day);
      expect(sun.bearing).toBeCloseTo(peak.bearing, 2);
      expect(passage.angle).toBeCloseTo(sun.angle, 2);
      expect(passage.sunTime).toBeCloseTo(sun.sunTime, 3);
    }
  }
});

test('horizonAt reads the skyline between its points, and holds its ends outside it', () => {
  // The skyline against which the sun is seen: hundredths of a degree, ten for each degree from bearing 35 to 325.
  const [first, second] = aosta.horizon as [number, number];
  expect(horizonAt(aosta, 35)).toBeCloseTo(first / 100, 6);
  expect(horizonAt(aosta, 35.05)).toBeCloseTo((first + second) / 200, 6);
  expect(horizonAt(aosta, 0)).toBeCloseTo(first / 100, 6);
  expect(horizonAt(aosta, 180)).toBeCloseTo(aosta.horizon[1450]! / 100, 6);
  expect(horizonAt(aosta, 325)).toBeCloseTo(aosta.horizon[2900]! / 100, 6);
  expect(horizonAt(aosta, 360)).toBeCloseTo(aosta.horizon[2900]! / 100, 6);
});

test('the clocks change, also when the browser is in another time zone', async () => {
  // The first zone is the one of the Aosta Valley; the others are behind it and ahead of it, with their own changes.
  for (const zone of ['Europe/Rome', 'America/Los_Angeles', 'Pacific/Auckland']) {
    vi.stubEnv('TZ', zone);
    // A formatter without a zone of its own takes the browser's when it is made, so the module is loaded again.
    vi.resetModules();
    const sun = await import('../../src/hours/sun');
    expect(new Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(zone);

    for (const [day, hours, midnight, noon] of [
      ['2027-03-28', 23, '2027-03-28T00:00+01:00', '2027-03-28T12:00+02:00'],
      ['2027-10-31', 25, '2027-10-31T00:00+02:00', '2027-10-31T12:00+01:00'],
      ['2027-06-21', 24, '2027-06-21T00:00+02:00', '2027-06-21T12:00+02:00'],
    ] as const) {
      const read = sun.readDay(day, aosta);
      expect(read.minutes, `${day} in ${zone}`).toBe(hours * 60);
      expect(read.start, `${day} in ${zone}`).toBe(Date.parse(midnight));
      expect(sun.momentOf(day, 12 * 60), `${day} in ${zone}`).toBe(Date.parse(noon));
      expect(sun.dayOf(read.start), zone).toBe(day);
      expect(sun.dayOf(read.start - 1), zone).not.toBe(day);
      expect(sun.dayOf(read.start + read.minutes * minute - 1), zone).toBe(day);
      expect(sun.dayOf(read.start + read.minutes * minute), zone).not.toBe(day);
    }

    // The clock times on both sides of each change.
    expect(sun.momentOf('2027-03-28', 90), zone).toBe(Date.parse('2027-03-28T01:30+01:00'));
    expect(sun.momentOf('2027-03-28', 119), zone).toBe(Date.parse('2027-03-28T01:59+01:00'));
    // Spring skips the hour from 2:00: such a clock time gives the moment an hour later.
    expect(sun.momentOf('2027-03-28', 150), zone).toBe(Date.parse('2027-03-28T03:30+02:00'));
    expect(sun.momentOf('2027-03-28', 210), zone).toBe(Date.parse('2027-03-28T03:30+02:00'));
    expect(sun.momentOf('2027-10-31', 90), zone).toBe(Date.parse('2027-10-31T01:30+02:00'));
    expect(sun.momentOf('2027-10-31', 210), zone).toBe(Date.parse('2027-10-31T03:30+01:00'));
    expect(sun.clockText(Date.parse('2027-10-31T03:05+01:00')), zone).toBe('3:05');
    // In 1966 the clocks went forward at midnight itself.
    expect(sun.momentOf('1966-05-22', 12 * 60), zone).toBe(Date.parse('1966-05-22T12:00+02:00'));
  }
  expect(clockText(Date.parse('2026-06-21T06:45+02:00'))).toBe('6:45');
  // Also between two whole minutes.
  expect(momentOf('2026-06-21', 12 * 60 + 0.5)).toBe(Date.parse('2026-06-21T12:00:30+02:00'));
});
