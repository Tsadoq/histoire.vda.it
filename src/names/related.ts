/** The columns of `names.json` that count here. */
export interface RelatedColumns {
  id: string[];
  /** In map units; `null` without a position. */
  x: (number | null)[];
  y: (number | null)[];
  themes: number[][];
  communes: number[][];
  words: { themes: string[] };
}

/** The words of `families.json`, each with the names that come from it. */
export type Families = [word: string, ids: string[]][];

export interface Related {
  /** What the names have in common with the open one; `none` when there is nothing to offer. */
  reason: 'sameWord' | 'nearest' | 'sameCommune' | 'none';
  names: string[];
}

/** At most so many are offered for a name that shares its word with no other. */
const offered = 6;

/**
 * The other names from the same word, nearest first, or else a few that share a theme: the nearest, or those from the
 * same commune for a name without a position.
 */
export function findRelated(names: RelatedColumns, families: Families, id: string): Related {
  const { x, y, themes, communes, words } = names;
  const open = names.id.indexOf(id);
  const isPlaced = (row: number) => x[row] != null;
  /** The same for all placed names when the open one has no position, so that they keep the order of the file. */
  const wayTo = (row: number) => (isPlaced(open) ? Math.hypot(x[row]! - x[open]!, y[row]! - y[open]!) : 0);
  const nearestFirst = (rows: number[]) => [
    ...rows.filter(isPlaced).sort((a, b) => wayTo(a) - wayTo(b)),
    ...rows.filter((row) => !isPlaced(row)),
  ];
  const others = [...names.id.keys()].filter((row) => row !== open);
  const found = (reason: Related['reason'], rows: number[]): Related => ({
    reason,
    names: rows.map((row) => names.id[row]!),
  });

  const sameWord = new Set(families.flatMap(([, ids]) => (ids.includes(id) ? ids : [])));
  const relatives = others.filter((row) => sameWord.has(names.id[row]!));
  if (relatives.length) return found('sameWord', nearestFirst(relatives));

  // Two names of unknown origin, or both of the theme `other`, have nothing in common.
  const known = themes[open]!.filter((theme) => !['unknown', 'other'].includes(words.themes[theme]!));
  const sameTheme = others.filter((row) => themes[row]!.some((theme) => known.includes(theme)));
  const [reason, rows] = isPlaced(open)
    ? (['nearest', nearestFirst(sameTheme.filter(isPlaced))] as const)
    : (['sameCommune', sameTheme.filter((row) => communes[row]!.some((one) => communes[open]!.includes(one)))] as const);
  return found(rows.length ? reason : 'none', rows.slice(0, offered));
}
