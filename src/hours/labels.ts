import type { HourPeak, Peak, Place } from './types';

/** A name and its box, in pixels on the whole circle: x is bearing * pixelsPerDegree, y is 0 at the horizon, negative above. */
export interface PlacedName {
  peak: Peak;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface Lettering {
  /** For a phone. */
  small: boolean;
  /** The size of letters that the visitor has set, as in CSS. */
  rem?: number;
  widthOf(text: string, font: string): number;
  /** The second line under the name of an hour peak. */
  under(peak: HourPeak): string;
}

export type Box = Pick<PlacedName, 'left' | 'top' | 'right' | 'bottom'>;

/** Sizes in pixels. `line` is how far the name of an hour peak stands above it, `sun` the radius of the disc. */
export const sizesOf = (small: boolean, rem = 16) =>
  small
    ? { name: 0.875 * rem, under: 0.75 * rem, other: 0.75 * rem, line: 34, sun: 9 }
    : { name: rem, under: 0.875 * rem, other: 0.8125 * rem, line: 42, sun: 12 };

/** Weight and size; whoever measures or draws adds the family. */
export const fontsOf = (small: boolean, rem?: number) => {
  const { name, under, other } = sizesOf(small, rem);
  return { name: `600 ${name}px`, under: `400 ${under}px`, other: `500 ${other}px` };
};

/** Between the line of an hour peak and its letters. */
export const besideLine = 6;

export const overlap = (one: Box, other: Box) =>
  one.left < other.right && one.right > other.left && one.top < other.bottom && one.bottom > other.top;

/**
 * Places the names once for the whole circle, so that they stay still while the view turns. `hourPeaks` keeps the order
 * of the place and is complete; `others` holds only the names that found room.
 */
export function placeNames(place: Place, pixelsPerDegree: number, { small, rem, widthOf, under }: Lettering) {
  const sizes = sizesOf(small, rem);
  const fonts = fontsOf(small, rem);
  const taken: Box[] = [];

  const hourPeaks = place.hourPeaks.map((peak, number): PlacedName => {
    const [x, y] = [peak.bearing * pixelsPerDegree, -peak.angle * pixelsPerDegree];
    const width = Math.max(widthOf(peak.name, fonts.name), widthOf(under(peak), fonts.under)) + besideLine + 4;
    // Two hour peaks can stand close together, so the names of the first two go apart.
    const isLeft = number === 0 && place.hourPeaks.length > 1;
    const bottom = y - sizes.line;
    const box = {
      left: isLeft ? x - width : x - 3,
      top: bottom - 2 * sizes.name - 8,
      right: isLeft ? x + 3 : x + width,
      bottom,
    };
    // The room below stays free too, and the other side, where a single name goes at the edge of the screen.
    taken.push({ ...box, ...(place.hourPeaks.length === 1 && { left: x - width }), bottom: y });
    return { peak, ...box };
  });

  const others = place.others.flatMap((peak): PlacedName[] => {
    const [x, y] = [peak.bearing * pixelsPerDegree, -peak.angle * pixelsPerDegree];
    const half = widthOf(peak.name, fonts.other) / 2 + 5;
    for (const level of [0, 1, 2]) {
      const bottom = y - 10 - level * (sizes.other + 7);
      const box = { left: x - half, top: bottom - sizes.other - 5, right: x + half, bottom };
      const line = { left: x - 2, top: bottom, right: x + 2, bottom: y };
      if (taken.some((other) => overlap(box, other) || overlap(line, other))) continue;
      taken.push(box, line);
      return [{ peak, ...box }];
    }
    return [];
  });

  return { hourPeaks, others };
}
