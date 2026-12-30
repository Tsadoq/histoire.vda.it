import type { Language } from '../languages';
import type { HourPeak, Peak, Place } from './types';

const radian = Math.PI / 180;
const minuteLength = 60_000;
const dayLength = 24 * 60 * minuteLength;

export const within = (value: number, from: number, to: number) => Math.max(from, Math.min(to, value));

/** The days since noon on 1 January 2000, from which both formulas of the sky count. */
const daysSince2000 = (moment: number) => (moment - Date.UTC(2000, 0, 1, 12)) / dayLength;

/** Where a point of the sky stands, from its right ascension and declination in degrees. */
export function inSky(moment: number, { latitude, longitude }: Place, rightAscension: number, declination: number) {
  // Sidereal time at Greenwich: Meeus, Astronomical Algorithms, 2nd ed., formula 12.4, without the T² and T³ terms.
  const sidereal = 280.46061837 + 360.98564736629 * daysSince2000(moment);
  const fromSouth = ((((sidereal + longitude - rightAscension + 180) % 360) + 360) % 360) - 180;
  const [hourAngle, phi, delta] = [fromSouth * radian, latitude * radian, declination * radian];
  const sine = Math.sin(phi) * Math.sin(delta) + Math.cos(phi) * Math.cos(delta) * Math.cos(hourAngle);
  const bearing = Math.atan2(Math.sin(hourAngle), Math.cos(hourAngle) * Math.sin(phi) - Math.tan(delta) * Math.cos(phi));
  return { bearing: bearing / radian + 180, angle: Math.asin(sine) / radian, fromSouth };
}

/** Where the sun stands, and the time that a sundial shows, in hours. */
export function sunAt(moment: number, place: Place): { bearing: number; angle: number; sunTime: number } {
  // US Naval Observatory, "Computing Approximate Solar Coordinates", aa.usno.navy.mil/faq/sun_approx: about 1′, 1800–2200.
  const days = daysSince2000(moment);
  const anomaly = (357.529 + 0.98560028 * days) * radian;
  const longitude = (280.459 + 0.98564736 * days + 1.915 * Math.sin(anomaly) + 0.02 * Math.sin(2 * anomaly)) * radian;
  const tilt = (23.439 - 3.6e-7 * days) * radian;
  const rightAscension = Math.atan2(Math.cos(tilt) * Math.sin(longitude), Math.cos(longitude)) / radian;
  const declination = Math.asin(Math.sin(tilt) * Math.sin(longitude)) / radian;
  const { bearing, angle, fromSouth } = inSky(moment, place, rightAscension, declination);
  return { bearing, angle, sunTime: 12 + fromSouth / 15 };
}

const inRome = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Rome',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});
const clockOf = (moment: number) =>
  Object.fromEntries(inRome.formatToParts(moment).map(({ type, value }) => [type, value])) as Record<
    'year' | 'month' | 'day' | 'hour' | 'minute' | 'second',
    string
  >;

/** How far the clocks are ahead of UTC, in milliseconds. */
function aheadOfUtc(moment: number) {
  const { year, month, day, hour, minute, second } = clockOf(moment);
  return Date.UTC(+year, +month - 1, +day, +hour, +minute, +second) - Math.floor(moment / 1000) * 1000;
}

/** The day in the Aosta Valley, such as `2026-06-21`. */
export function dayOf(moment: number): string {
  const { year, month, day } = clockOf(moment);
  return `${year}-${month}-${day}`;
}

/** The moment at a clock time of a day, in minutes after midnight, also when the clocks change on that day. */
export function momentOf(day: string, minutes: number): number {
  const inUtc = Date.parse(`${day}T00:00:00Z`) + minutes * minuteLength;
  // Step one finds about the moment; step two takes how far the clocks are ahead there, which differs near a change.
  return inUtc - aheadOfUtc(inUtc - aheadOfUtc(inUtc));
}

/** The clock time in the Aosta Valley, such as `9:42`. */
export function clockText(moment: number): string {
  const { hour, minute } = clockOf(moment);
  return `${+hour}:${minute}`;
}

/** A sun time as `9:42`. */
export function sunText(sunTime: number): string {
  const minutes = Math.round(sunTime * 60);
  return `${Math.floor(minutes / 60) % 24}:${String(minutes % 60).padStart(2, '0')}`;
}

/** A time such as `9:42` as a sentence has it: in French `9 h 42`, on one line. */
export const inSentence = (language: Language, time: string) =>
  language === 'fr' ? time.replace(':', '\u00a0h\u00a0') : time;

/** Whether the hour in a name is right: the sun time is at most about a minute and a half from it (0.026 hours). */
export const isExact = (sunTime: number, hour: number) => Math.abs(sunTime - hour) < 0.026;

/** The angle of the skyline at a bearing. */
export function horizonAt({ horizon }: Place, bearing: number): number {
  const at = within((bearing - 35) * 10, 0, horizon.length - 1);
  const before = Math.min(horizon.length - 2, Math.floor(at));
  const [from, to] = [horizon[before]!, horizon[before + 1]!];
  return (from + (to - from) * (at - before)) / 100;
}

export type Sun = ReturnType<typeof sunAt>;

/** Whether the sun reaches the place: it stands over the mountains. */
export const isLit = (sun: Sun, place: Place) => sun.angle > horizonAt(place, sun.bearing);

/** Whether the sun is up and in line with a peak, above it or behind it. */
export const isInLine = (sun: Sun, peak: Peak) => sun.angle > 0 && Math.abs(sun.bearing - peak.bearing) < 0.6;

/** When the sun stands in line with an hour peak, and whether it is above it or hidden. */
interface Passage {
  moment: number;
  sunTime: number;
  angle: number;
  above: boolean;
}

export interface Day {
  /** Such as `2026-06-21`. */
  day: string;
  /** Its midnight. */
  start: number;
  /** 1,380, 1,440 or 1,500: the clocks change twice a year. */
  minutes: number;
  /** The largest angle of the sun. */
  highest: number;
  path: [bearing: number, angle: number][];
  /** The moments from which and to which the sun reaches the place; several when mountains break the day. */
  light: [from: number, to: number][];
  /** One for each hour peak. */
  passages: Passage[];
}

/** When the sun stands in line with a peak on the day that begins at this midnight of UTC. */
function passageOf(peak: HourPeak, place: Place, midnight: number): Passage {
  // Between these hours of UTC the sun passes every hour peak, and its bearing only grows.
  let [from, to] = [midnight + 2 * 60 * minuteLength, midnight + 22 * 60 * minuteLength];
  while (to - from > 50) {
    const middle = (from + to) / 2;
    if (sunAt(middle, place).bearing < peak.bearing) from = middle;
    else to = middle;
  }
  const { angle, sunTime } = sunAt(to, place);
  return { moment: to, sunTime, angle, above: angle > peak.angle };
}

function calculateDay(day: string, place: Place): Day {
  const start = momentOf(day, 0);
  const minutes = (momentOf(day, 24 * 60) - start) / minuteLength;
  const inUtc = Date.parse(`${day}T00:00:00Z`);
  const passages = place.hourPeaks.map((peak) => passageOf(peak, place, inUtc));
  const read: Day = { day, start, minutes, highest: -90, path: [], light: [], passages };

  let wasLit = false;
  for (let at = 0; at <= minutes; at++) {
    const moment = start + at * minuteLength;
    const sun = sunAt(moment, place);
    read.highest = Math.max(read.highest, sun.angle);
    if (sun.angle > -3 && at % 4 === 0) read.path.push([sun.bearing, sun.angle]);

    const lit = isLit(sun, place);
    if (lit && !wasLit) read.light.push([moment, moment]);
    // A stretch of light ends at the first minute without sun.
    if (lit || wasLit) read.light.at(-1)![1] = moment;
    wasLit = lit;
  }
  return read;
}

/** The last day that was read at each place. */
const lastRead = new WeakMap<Place, Day>();

/** What the sun does on one day at a place. Gives the same object while day and place stay. */
export function readDay(day: string, place: Place): Day {
  const last = lastRead.get(place);
  if (last?.day === day) return last;
  const read = calculateDay(day, place);
  lastRead.set(place, read);
  return read;
}

/** The moment of a year when the sun stands above a peak at a sun time closest to the hour in its name. */
export function bestMoment(peak: HourPeak, place: Place, year: number): number {
  let best = { moment: NaN, off: Infinity };
  for (let midnight = Date.UTC(year, 0, 1); midnight < Date.UTC(year + 1, 0, 1); midnight += dayLength) {
    const { moment, sunTime, above } = passageOf(peak, place, midnight);
    // Any day above the peak is better than one behind it.
    const off = Math.abs(sunTime - peak.hour) + (above ? 0 : 24);
    if (off < best.off) best = { moment, off };
  }
  return best.moment;
}
