export interface Found {
  /** The place's index in the columns of the names. */
  place: number;
  /** The name that holds the text, where the place's own does not. */
  otherName?: string;
}

/** The words of a text in small letters without accents, "St" written out; whatever is no letter or digit parts two words. */
const wordsOf = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replaceAll('œ', 'oe')
    .replaceAll('æ', 'ae')
    // Some apostrophes are letters to Unicode, but none of these two sorts.
    .split(/[^\p{Ll}\p{Lo}\p{N}]+/u)
    .filter(Boolean)
    .map((word) => (/^ste?$/.test(word) ? word.replace('st', 'saint') : word));

function prepare(name: string) {
  const words = wordsOf(name);
  return {
    spaced: words.join(' '),
    // Visitors leave spaces out or put more in, so these have none: the whole name, and from each word to the end.
    joined: words.join(''),
    endings: words.map((_, first) => words.slice(first).join('')),
  };
}

/** The list of results for each way to hold the text, for a place's own name and for its other names. */
const ownLists = [0, 1, 2, 4, 5, 7];
const otherLists = [3, 3, 3, 6, 6, 7];

/** Finds the names that hold a text, the best first and in alphabetical order among equals. A text without letters or digits is no search. */
export function createSearch({ name, otherNames }: { name: string[]; otherNames: string[][] }) {
  const { compare } = new Intl.Collator('fr');
  const places = name
    .map((own, place) => ({ place, own: prepare(own), others: otherNames[place]!.map(prepare) }))
    .sort((a, b) => compare(name[a.place]!, name[b.place]!));

  return (typed: string): Found[] | undefined => {
    const text = prepare(typed);
    if (!text.joined) return undefined;

    /** The first of these ways that is true, the best being first; the last stands for a name without the text. */
    const wayOf = ({ spaced, joined, endings }: typeof text) =>
      [
        joined === text.joined,
        spaced.startsWith(text.spaced),
        joined.startsWith(text.joined),
        spaced.includes(` ${text.spaced}`),
        endings.some((ending) => ending.startsWith(text.joined)),
        joined.includes(text.joined),
        true,
      ].indexOf(true);

    const lists: Found[][] = [[], [], [], [], [], [], [], []];
    for (const { place, own, others } of places) {
      const ways = others.map(wayOf);
      const best = Math.min(...ways);
      const ownList = ownLists[wayOf(own)];
      const otherList = otherLists[best];
      if (ownList !== undefined) lists[ownList]!.push({ place });
      else if (otherList !== undefined) lists[otherList]!.push({ place, otherName: otherNames[place]![ways.indexOf(best)] });
    }
    return lists.flat();
  };
}
