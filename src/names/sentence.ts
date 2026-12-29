import { valueTexts, type Choice, type FilterTexts, type Group } from './filter';

/** A word of the sentence that can be changed. Without a value it stands for all of its group. */
export interface Word {
  group: Group;
  value?: string;
  text: string;
}

/** The sentence that says what is chosen, in pieces: plain text, and the words that can be changed. */
export function sentenceOf(texts: FilterTexts, chosen: Choice): (string | Word)[] {
  const { whole, or, any } = texts.names.filter.sentence;
  const values = valueTexts(texts);

  const wordsOf = (group: Group): (string | Word)[] => {
    if (!chosen[group].length) return [{ group, text: any[group] }];
    return chosen[group].flatMap((value, at, { length }) => {
      const word = { group, value, text: values[group][value]!.inSentence };
      if (at === 0) return [word];
      return [at === length - 1 ? ` ${or} ` : ', ', word];
    });
  };

  // Splitting by a group in brackets keeps what it matched, at every second place.
  return whole.split(/\{(\w+)\}/).flatMap((piece, at) => (at % 2 ? wordsOf(piece as Group) : [piece]));
}
