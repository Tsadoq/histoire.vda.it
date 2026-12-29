import { useEffect, useState } from 'preact/hooks';
import type { Language } from '../languages';
import type { Texts } from '../texts';

export interface Explanation {
  text: string;
  /** The same as `text` where there is no more to say. */
  details: string;
  languages: (keyof Texts['languageGroups'])[];
  theme: keyof Texts['themes'];
  links: string[];
  source?: string;
  /** The old word that the name comes from. */
  word?: string;
  /** The same number for those that say the same. Missing where the dataset has no groups for the place. */
  group?: number;
  /** Another name of the place, when the explanation is about that one. */
  given?: string;
  /** Stands only where the explanation is in doubt. */
  note?: keyof Texts['names']['card']['notes'];
}

/** The number of files over which `data/explanations.py` spreads the places. */
const fileCount = 64;

/** In milliseconds, after which an answer counts as lost. */
const timeLimit = 20_000;

/** Asks once, because the card has a button to ask again. */
export async function loadForCard<Content>(address: string): Promise<Content> {
  const file = await fetch(address, { signal: AbortSignal.timeout(timeLimit) });
  if (!file.ok) throw new Error(`${address} answers ${file.status}.`);
  return file.json();
}

async function load(id: string, language: Language): Promise<Explanation[]> {
  const number = Number(id.replace('vda-', '')) % fileCount;
  const address = `/data/explanations/${language}/${String(number).padStart(2, '0')}.json`;
  return (await loadForCard<Record<string, Explanation[]>>(address))[id]!;
}

/**
 * Loads the explanations of a place, in the order in which they show. Until then there is neither a list nor a failure.
 * Another place needs another component, by its `key`.
 */
export function useExplanations(id: string, language: Language) {
  const [answer, setAnswer] = useState<{ explanations?: Explanation[] }>();
  const ask = () => {
    setAnswer(undefined);
    load(id, language).then(
      (explanations) => setAnswer({ explanations }),
      () => setAnswer({}),
    );
  };
  useEffect(ask, []);

  return { explanations: answer?.explanations, hasFailed: !!answer && !answer.explanations, tryAgain: ask };
}
