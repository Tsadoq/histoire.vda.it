// Runs in the browser: the card by itself on the names page, with a state that the test gives.
import { h, render } from 'preact';
import type { Language } from '../../src/languages';
import Card from '../../src/names/Card';
import type { openState, State } from '../../src/names/state';
import { texts } from '../../src/texts';
import type { MadeUp } from './card';

let now: State;
let tell: (state: State) => void;

const state: ReturnType<typeof openState> = {
  get: () => now,
  set(change) {
    now = { ...now, ...change };
    tell(now);
  },
  subscribe(listener) {
    tell = listener;
    return () => true;
  },
};

type Names = Parameters<typeof Card>[0]['names'];

/** Puts the made-up places after those of the dataset. */
function add(places: MadeUp[], { words, ...names }: Names) {
  const numberOf = (list: string[], word: string) => (list.includes(word) ? list.indexOf(word) : list.push(word) - 1);
  for (const { id, name, kind, status, height, agreement = 'single_claim' } of places) {
    names.id.push(id);
    names.name.push(name);
    names.kind.push(numberOf(words.kind, kind));
    names.status.push(numberOf(words.status, status));
    names.height.push(height);
    names.agreement.push(numberOf(words.agreement, agreement));
  }
}

export async function show(language: Language, given: Partial<State>, places: MadeUp[]) {
  now = {
    themes: [],
    kinds: [],
    languages: [],
    colourBy: 'themes',
    explanation: 0,
    view: 'explanation',
    form: 'buttons',
    ...given,
  };
  const names: Names = await (await fetch('/data/names.json')).json();
  add(places, names);
  // Without a box of its own, so that the card lies in `<main>` as it does in the program of the page.
  const place = document.createElement('div');
  place.style.display = 'contents';
  document.querySelector('.map-credit')!.before(place);
  render(h(Card, { state, names, texts: texts[language], language, cut: 'Cut' }), place);
}

export const { get, set } = state;
