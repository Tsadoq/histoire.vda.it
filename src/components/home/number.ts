import type { Language } from '../../languages';

/** 2365 as `2.365`, `2 365` or `2,365`, with the same space in French that the texts have. */
export const written = (language: Language, value: number) =>
  // Italian leaves the separator out below 10,000 unless told.
  value.toLocaleString(language, { useGrouping: 'always' }).replace('\u202f', '\u00a0');
