export const groups = ['themes', 'kinds', 'languages'] as const;
export type Group = (typeof groups)[number];

/** The part of `names.json` that says which ids and values there are. */
interface Names {
  id: string[];
  words: { kind: string[]; themes: string[]; languages: string[] };
}

/** Each list is in the order in which its values were chosen. */
interface Address {
  /** The id of the open name. */
  name?: string;
  themes: string[];
  kinds: string[];
  languages: string[];
}

export interface State extends Address {
  colourBy: Group;
  /** Which explanation of the open name shows, from 0. */
  explanation: number;
  view: 'explanation' | 'related' | 'cut';
  panel?: 'filter' | 'list';
  /** How the filter is laid out. The device remembers it. */
  form: 'buttons' | 'sentence';
}

/** What `history.state` holds. */
interface Step {
  /** The same for all steps that were made from one link. */
  visit: number;
  /** How many steps this visit made to get here. */
  step: number;
  /** In which view the card of this step shows its name. */
  view: State['view'];
}

const formKey = 'filter-form';

/** A group in which nothing is chosen colours nothing, so another one with a choice takes its place. */
function colouring(state: State): Group {
  if (state[state.colourBy].length) return state.colourBy;
  return groups.find((group) => state[group].length > 1) ?? groups.find((group) => state[group].length) ?? state.colourBy;
}

/** Reads the part of an address from `#` on. What this dataset does not know is left out. */
export function fromAddress(hash: string, { id, words }: Names): Address {
  const parts = new URLSearchParams(hash.slice(1));
  const known = (key: string, values: string[]) => [
    ...new Set(parts.getAll(key).filter((value) => values.includes(value))),
  ];
  return {
    name: known('nom', id)[0],
    themes: known('theme', words.themes),
    kinds: known('kind', words.kind),
    // The dataset has no word for a name without a language.
    languages: known('language', [...words.languages, 'not_known']),
  };
}

/** The state of the names page. It keeps the open name and the filters in the address. */
export function openState(names: Names) {
  const listeners = new Set<(state: State) => void>();

  let here: Step;
  /** Set while the browser goes back to step 0, which takes it some time. The address waits until then. */
  let returning: ReturnType<typeof setTimeout> | undefined;
  /** A step can come from another version of the page, which had other views or none. */
  const viewHere = (): State['view'] =>
    here.view === 'related' || here.view === 'cut' ? here.view : 'explanation';
  const arrive = () => {
    here = history.state ?? { visit: Date.now(), step: 0, view: 'explanation' };
    history.replaceState(here, '');
    return { ...fromAddress(location.hash, names), view: viewHere() };
  };

  // The storage throws where the visitor has forbidden it; the form then lasts as long as the page.
  let form: State['form'] = 'buttons';
  try {
    if (localStorage.getItem(formKey) === 'sentence') form = 'sentence';
  } catch {}

  let state: State = {
    ...arrive(),
    colourBy: 'themes',
    explanation: 0,
    form,
  };
  state.colourBy = colouring(state);

  const change = (changed: Partial<State>) => {
    const otherName = 'name' in changed && changed.name !== state.name;
    state = { ...state, ...(otherName && { explanation: 0, view: 'explanation' }), ...changed };
    // Not after every change, or a group chosen by hand could not stay before it has a value.
    if (groups.some((group) => group in changed)) state.colourBy = colouring(state);
  };
  const write = ({ name, themes, kinds, languages, view }: State, number = here.step) => {
    const parts = new URLSearchParams(name && { nom: name });
    for (const theme of themes) parts.append('theme', theme);
    for (const kind of kinds) parts.append('kind', kind);
    for (const language of languages) parts.append('language', language);
    const url = new URL(location.href);
    url.hash = `${parts}`;
    if (url.hash === location.hash && view === here.view) return;
    const step = { ...here, step: number, view };
    // WebKit throws after 100 calls in 10 seconds. The next change then writes the address.
    try {
      history[number === here.step ? 'replaceState' : 'pushState'](step, '', url);
      here = step;
    } catch {}
  };
  const addStep = () => write(state, here.step + 1);
  const endReturn = () => {
    returning = undefined;
    write({ ...state, name: undefined });
    // Opened while the browser was on its way.
    if (state.name) addStep();
  };
  const tell = () => listeners.forEach((listener) => listener(state));

  addEventListener('popstate', () => {
    const returned = returning;
    clearTimeout(returning);
    returning = undefined;
    if (history.state?.visit !== here.visit) {
      change(arrive());
    } else {
      here = history.state;
      if (returned) return endReturn();
      // The step may be older than a filter chosen beside the card, which outlives the card.
      change({ name: fromAddress(location.hash, names).name, view: viewHere() });
      write(state);
    }
    tell();
  });

  return {
    get: () => state,
    set(changed: Partial<State>) {
      const before = state;
      change(changed);
      if (!returning) {
        // Only opening a name adds a step, so that "back" closes the card or shows the name before it.
        if (state.name && state.name !== before.name) {
          addStep();
        } else if (before.name && !state.name && here.step > 0) {
          history.go(-here.step);
          // A browser drops the oldest steps of a long history. Going to one of them does nothing, and no event comes.
          returning = setTimeout(endReturn, 1000);
        } else {
          write(state);
        }
      }
      try {
        if (state.form !== before.form) localStorage.setItem(formKey, state.form);
      } catch {}
      tell();
    },
    /** Returns a function that ends it. */
    subscribe(listener: (state: State) => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
