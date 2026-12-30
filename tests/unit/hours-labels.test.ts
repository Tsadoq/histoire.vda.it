import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { besideLine, placeNames, type PlacedName } from '../../src/hours/labels';
import { placeIds, type HourPeak, type HoursTexts, type Peak, type Place } from '../../src/hours/types';
import { languages } from '../../src/languages';
import { written } from '../../src/number';
import { texts } from '../../src/texts';

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const read = (id: string): Place =>
  JSON.parse(readFileSync(new URL(`../../public/data/hours/${id}.json`, import.meta.url), 'utf8'));

const sizeOf = (font: string) => Number(/([\d.]+)px/.exec(font)![1]);
/** Every letter is as wide as an average one. */
const widthOf = (text: string, font: string) => text.length * 0.6 * sizeOf(font);

const overlap = (one: Box, other: Box) =>
  one.left < other.right && other.left < one.right && one.top < other.bottom && other.top < one.bottom;

const columnOf = ({ peak }: PlacedName, scale: number) => peak.bearing * scale;
const summitOf = ({ peak }: PlacedName, scale: number) => -peak.angle * scale;

/** The names that another name runs through, or the line from another name to its peak. */
const clashesOf = (names: PlacedName[], scale: number) =>
  names.flatMap((one) =>
    names
      .filter((other) => other !== one)
      .filter((other) => {
        const column = columnOf(other, scale);
        const line = { left: column, right: column, top: other.bottom, bottom: summitOf(other, scale) };
        return overlap(one, other) || overlap(one, line);
      })
      .map((other) => `${one.peak.name} and ${other.peak.name}`),
  );

/** From the lowest to the highest scale that the height of a screen and the sun of a day ask for. */
const screens = [
  { width: 1440, small: false, scales: [5.4, 7, 9, 11, 13, 15] },
  { width: 390, small: true, scales: [4.1, 5, 6.5, 8, 10, 12] },
];

describe.each(screens)('at $width pixels', ({ small, scales }) => {
  test.each(placeIds)('names keep apart, and none that must show is missing: %s', (id) => {
    const place = read(id);
    for (const language of languages) {
      const { hourWords, view }: HoursTexts = texts[language].hours;
      const under = ({ hour, height }: HourPeak) =>
        view.underName.replace('{hour}', hourWords[hour]!.name).replace('{height}', written(language, height));

      // The second size of letters is one that a visitor may set.
      for (const [rem, scale] of [16, 24].flatMap((rem) => scales.map((scale) => [rem, scale] as const))) {
        const { hourPeaks, others } = placeNames(place, scale, { small, rem, widthOf, under });
        const names = [...hourPeaks, ...others];
        const at = `${language}, ${scale} pixels for each degree, letters of ${rem} pixels`;
        const [smallest, largest] = (small ? [12, 14] : [13, 16]).map((size) => `${(size / 16) * rem}px`) as [string, string];

        expect(hourPeaks.map(({ peak }) => peak), at).toEqual(place.hourPeaks);
        if (rem === 16) expect(others.length, at).toBeGreaterThanOrEqual(2);
        expect(new Set(names.map(({ peak }) => peak.id)).size, at).toBe(names.length);

        // Each name has room for its letters, and little more, over its own peak.
        for (const name of names) {
          const { peak, left, top, right, bottom } = name;
          const column = columnOf(name, scale);
          const number = hourPeaks.indexOf(name);
          const lines = number < 0 ? [peak.name] : [peak.name, under(peak as HourPeak)];
          const widest = (font: string) => Math.max(...lines.map((line) => widthOf(line, font)));
          const what = `${peak.name}, ${at}`;
          expect(right - left, what).toBeGreaterThanOrEqual(widest(smallest));
          expect(right - left, what).toBeLessThan(widest(largest) + 20);
          expect(bottom - top, what).toBeGreaterThanOrEqual(lines.length * sizeOf(smallest));
          expect(bottom, what).toBeLessThanOrEqual(summitOf(name, scale));
          expect(column, what).toBeGreaterThan(left);
          expect(column, what).toBeLessThan(right);
          if (number < 0) continue;
          // Only the first of two hour peaks has its name on the left of its line.
          const side = number === 0 && hourPeaks.length > 1 ? column - left : right - column;
          expect(side, what).toBeGreaterThanOrEqual(Math.max(widthOf(peak.name, largest), widest(smallest)) + besideLine);
        }

        expect(clashesOf(names, scale), at).toEqual([]);
        if (hourPeaks.length > 1) continue;
        // At the edge of the screen a single name goes to the other side of its line.
        const [only] = hourPeaks as [PlacedName];
        const turned = { ...only, left: 2 * columnOf(only, scale) - only.right, right: 2 * columnOf(only, scale) - only.left };
        expect(clashesOf([turned, ...others], scale), `turned, ${at}`).toEqual([]);
      }
    }
  });
});

const scale = 10;
const lettering = { small: false, widthOf, under: () => 'le 12, 3.945 m' };
const peakAt = (name: string, x: number, y: number) => ({ id: name, name, height: 3000, bearing: 180 + x / scale, angle: 15 + y / scale });
/** An hour peak and others around it, each so many pixels to its right and over it. */
const placeWith = (...others: Peak[]): Place => ({
  ...{ id: 'saint-pierre', latitude: 45.7, longitude: 7.2, horizon: [], top: 30 },
  hourPeaks: [{ ...peakAt('Grivola', 0, 0), hour: 12 }],
  others,
});

test('a name leaves room for that of an hour peak, and else stands right over its own peak', () => {
  const [hourPeak] = placeNames(placeWith(), scale, lettering).hourPeaks;
  // The name on either side of its line, and what lies between it and its peak.
  const { right, top } = hourPeak!;
  const column = columnOf(hourPeak!, scale);
  const room = { left: 2 * column - right, right, top, bottom: summitOf(hourPeak!, scale) };

  const wrong: string[] = [];
  for (let x = -300; x <= 300; x += 5) {
    for (let y = -100; y <= 300; y += 5) {
      const peak = peakAt('Valletta', x, y);
      const [name] = placeNames(placeWith(peak), scale, lettering).others;
      if (name && overlap(name, room)) wrong.push(`covered from ${x}, ${y}`);

      const [column, summit] = [peak.bearing * scale, -peak.angle * scale];
      const half = widthOf(peak.name, '13px') / 2;
      const around = { left: column - half - 20, right: column + half + 20, top: summit - 50, bottom: summit + 20 };
      if (!overlap(around, room) && !(name && name.bottom > summit - 15)) wrong.push(`not right over ${x}, ${y}`);
    }
  }
  expect(wrong).toEqual([]);
});

test('the names of peaks that stand close together rise over each other', () => {
  const close = [peakAt('Rho', 300, 0), peakAt('Punta Chaly', 325, 0), peakAt('Becca Conge', 273, 0)];
  const { others } = placeNames(placeWith(...close), scale, lettering);
  expect(others.map(({ peak }) => peak)).toEqual(close);
  expect(clashesOf(others, scale)).toEqual([]);
  expect(others[1]!.bottom).toBeLessThan(others[0]!.top);
  expect(others[2]!.bottom).toBeLessThan(others[1]!.top);
});

test('two hour peaks take only the side of their line where their name stands', () => {
  const place = placeWith(peakAt('Valletta', 340, 0));
  const second = { ...peakAt('Nona', 400, 0), hour: 12 };
  const { others } = placeNames({ ...place, hourPeaks: [...place.hourPeaks, second] }, scale, lettering);
  expect(others[0]!.bottom).toBeGreaterThan(summitOf(others[0]!, scale) - 15);
});
