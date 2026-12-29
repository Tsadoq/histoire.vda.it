import type { Choice, FilterNames } from '../src/names/filter';

/** The number of names that a choice shows, by a rule of its own, since every release of the dataset has other numbers. */
export function shownBy({ kind, themes, languages, words }: FilterNames, choice: Partial<Choice>): number {
  const some = (chosen: string[] = [], has: (value: string) => boolean) => !chosen.length || chosen.some(has);
  return kind.filter(
    (own, row) =>
      some(choice.themes, (theme) => themes[row]!.includes(words.themes.indexOf(theme))) &&
      some(choice.kinds, (value) => own === words.kind.indexOf(value)) &&
      some(choice.languages, (language) =>
        language === 'not_known' ? !languages[row]!.length : languages[row]!.includes(words.languages.indexOf(language)),
      ),
  ).length;
}

/** A theme, a kind and a language that together show so many names. */
export function choiceShowing(names: FilterNames, count: number): Choice {
  for (const theme of names.words.themes) {
    for (const kind of names.words.kind) {
      for (const language of names.words.languages) {
        const choice = { themes: [theme], kinds: [kind], languages: [language] };
        if (shownBy(names, choice) === count) return choice;
      }
    }
  }
  throw new Error(`No choice shows ${count} names.`);
}
