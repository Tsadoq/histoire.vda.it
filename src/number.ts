import type { Language } from './languages';

/** 2365 as `2.365`, `2 365` or `2,365`, with the same space in French that the texts have. */
export const written = (language: Language, value: number) =>
  // Italian leaves the separator out below 10,000 unless told.
  value.toLocaleString(language, { useGrouping: 'always' }).replace('\u202f', '\u00a0');

/** The text for one or for several, with its number. French has "0 nom", the other two "0 nomi" and "0 names". */
export const counted = (language: Language, { one, other }: { one: string; other: string }, number: number) =>
  (new Intl.PluralRules(language).select(number) === 'one' ? one : other).replace('{count}', written(language, number));
