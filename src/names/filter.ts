import type { Texts } from '../texts';
import { groups, type Group, type State } from './state';

export { groups, type Group };

/** The chosen values. A group in which nothing is chosen lets every name through. */
export type Choice = Pick<State, Group>;

export const nothing: Choice = { themes: [], kinds: [], languages: [] };

/** The change of the state that chooses a value, or takes it back. */
export const flip = (choice: Choice, group: Group, value: string): Partial<Choice> => ({
  [group]: choice[group].includes(value)
    ? choice[group].filter((other) => other !== value)
    : [...choice[group], value],
});

export type FilterTexts = Pick<Texts, 'themes' | 'kinds' | 'languageGroups' | 'languageNotKnown'> & {
  names: Pick<Texts['names'], 'filter' | 'close' | 'themeLabel' | 'kindLabel' | 'languageLabel'>;
};

export const valueTexts = (texts: FilterTexts): Record<Group, Record<string, { name: string; inSentence: string }>> => ({
  themes: texts.themes,
  kinds: texts.kinds,
  languages: { ...texts.languageGroups, not_known: texts.languageNotKnown },
});

/** The columns of `names.json` that the filter reads; a number is a place in the list of the same name in `words`. */
export interface FilterNames {
  kind: number[];
  themes: number[][];
  languages: number[][];
  words: { kind: string[]; themes: string[]; languages: string[] };
}

/** What a name has in each group. */
export function valuesOf({ kind, themes, languages, words }: FilterNames, row: number): Record<Group, string[]> {
  const known = languages[row]!.map((at) => words.languages[at]!);
  return {
    themes: themes[row]!.map((at) => words.themes[at]!),
    kinds: [words.kind[kind[row]!]!],
    languages: known.length ? known : ['not_known'],
  };
}

/** The rows of the names that have one of the chosen values in every group. */
export function filterNames(names: FilterNames, choice: Choice): number[] {
  return [...names.kind.keys()].filter((row) => {
    const values = valuesOf(names, row);
    return groups.every((group) => !choice[group].length || choice[group].some((value) => values[group].includes(value)));
  });
}

/** How many names have each value, among those that the choice in the other two groups lets through. A value without names is missing. */
export function countValues(names: FilterNames, choice: Choice): Record<Group, Record<string, number>> {
  const counts: Record<Group, Record<string, number>> = { themes: {}, kinds: {}, languages: {} };
  for (const group of groups) {
    for (const row of filterNames(names, { ...choice, [group]: [] })) {
      for (const value of valuesOf(names, row)[group]) counts[group][value] = (counts[group][value] ?? 0) + 1;
    }
  }
  return counts;
}
