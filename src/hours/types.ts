import type { Language } from '../languages';
import type { Texts } from '../texts';
import type { HoursState } from './state';

/*
 * Bearings and angles are in degrees, a bearing clockwise from true north. A moment is in milliseconds, as `Date.now()`
 * gives it. Sun time and clock minutes are numbers: 11.5 is half past eleven, sun time.
 */

export const placeIds = ['aosta', 'chatillon', 'saint-vincent', 'saint-pierre', 'pallusieux'] as const;
export type PlaceId = (typeof placeIds)[number];

export interface Peak {
  id: string;
  name: string;
  /** In metres. */
  height: number;
  bearing: number;
  angle: number;
}

export interface HourPeak extends Peak {
  /** The sun time in its name: 14 for Barbeston from Saint-Vincent. */
  hour: number;
}

/** What `data/hours.py` writes for each place. */
export interface Place {
  id: PlaceId;
  latitude: number;
  longitude: number;
  /** In the order in which the sun passes them; the page opens on the last. */
  hourPeaks: HourPeak[];
  others: Peak[];
  /** 2,901 angles in hundredths of a degree, from bearing 35 to 325. */
  horizon: number[];
  /** The angle of the upper edge of the picture; the lower one is -7. */
  top: number;
}

type Hours = Texts['hours'];

/** The texts under `hours`. Those of a peak are found by its id, and the words for an hour by its number. */
export type HoursTexts = Omit<Hours, 'hourWords' | 'peaksInSentence' | 'notes'> & {
  hourWords: Record<string, Hours['hourWords']['10']>;
  peaksInSentence: Record<string, string>;
  notes: Record<PlaceId, Record<string, string>>;
};

/** What each part of the page gets. */
export interface PartProps {
  state: HoursState;
  texts: HoursTexts;
  language: Language;
}
