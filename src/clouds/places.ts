import { grey, type ShownName } from '../map/points';
import { metre } from '../map/view';
import { tops } from './state';

/** `above.json`: a list for each column, with one entry for each place. The places that are written first come first. */
export interface Columns {
  id: string[];
  name: string[];
  x: number[];
  y: number[];
  /** In metres. */
  height: number[];
  /** 0 is a peak, 1 a municipality and 2 another town or village. */
  kind: number[];
  /** The percentage of the land above each cloud top that can be set, from the lowest. */
  land: number[];
}

/** Its own height is in map units. */
export type Place = ShownName & { metres: number; kind: number; ownHeight: number };

export const readPlaces = ({ id, name, x, y, height, kind }: Columns): Place[] =>
  id.map((id, row) => ({
    id,
    name: name[row]!,
    x: x[row]!,
    y: y[row]!,
    metres: height[row]!,
    ownHeight: height[row]! * metre,
    kind: kind[row]!,
    approximate: false,
    colour: grey,
  }));

/** The one rule for the picture and the numbers. */
export const isAbove = ({ metres }: { metres: number }, top: number) => metres > top;

/** What is above the clouds: the percentage of the land, the number of peaks, and that of towns and villages. */
export function numbersAt(top: number, { height, kind, land }: Columns) {
  const above = kind.filter((_, row) => isAbove({ metres: height[row]! }, top));
  const peaks = above.filter((kind) => kind === 0).length;
  return { land: land[(top - tops.lowest) / tops.step]!, peaks, towns: above.length - peaks };
}
