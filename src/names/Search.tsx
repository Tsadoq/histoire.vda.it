import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Language } from '../languages';
import { counted } from '../number';
import type { Texts } from '../texts';
import { useCloseOutside } from './closing';
import { createSearch } from './search';
import type { openState } from './state';
import './Search.css';

interface Props {
  language: Language;
  texts: Pick<Texts['names'], 'search' | 'notOnMap'>;
  /** The columns of `names.json` that the results show. Missing until they have arrived, like the state. */
  names?: {
    id: string[];
    name: string[];
    otherNames: string[][];
    x: (number | null)[];
    communes: number[][];
    words: { communes: string[] };
  };
  state?: Pick<ReturnType<typeof openState>, 'set'>;
}

const optionId = (at: number) => `search-result-${at}`;

/** The field that finds a name, with its results. */
export default function Search({ language, texts, names, state }: Props) {
  const field = useRef<HTMLInputElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const [typed, setTyped] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  const search = useMemo(() => names && createSearch(names), [names]);
  const results = useMemo(() => (open ? search?.(typed) : undefined), [search, typed, open]);
  const expanded = !!results?.length;

  const type = (text: string) => {
    setTyped(text);
    setOpen(true);
    setActive(0);
  };

  useEffect(() => {
    // Typed before the program of the page had started.
    if (field.current!.value) type(field.current!.value);
  }, []);

  // Not when the field loses the focus: on a phone that also happens when the visitor puts the keyboard away.
  useCloseOutside(open, area, () => setOpen(false));

  useEffect(() => {
    if (expanded) document.getElementById(optionId(active))!.scrollIntoView({ block: 'nearest' });
  }, [expanded, results, active]);

  const choose = (at: number) => {
    state!.set({ name: names!.id[results![at]!.place]! });
    type('');
    setOpen(false);
    // The keyboard on the screen would cover what opens.
    if (matchMedia('(pointer: coarse)').matches) field.current!.blur();
  };

  const press = (event: KeyboardEvent) => {
    // Then the keys belong to the system's own list of characters.
    if (event.isComposing) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (expanded) setActive(Math.max(0, Math.min(active + (event.key === 'ArrowDown' ? 1 : -1), results.length - 1)));
      else setOpen(true);
    } else if (event.key === 'Enter' && expanded) {
      choose(active);
    } else if (event.key === 'Escape' && typed) {
      if (results) setOpen(false);
      else type('');
    } else {
      return;
    }
    // Whatever else is open then stays open on Escape.
    event.preventDefault();
  };

  return (
    <div class="search" ref={area}>
      <div class="search-field">
        <input
          ref={field}
          class="glass"
          type="text"
          role="combobox"
          aria-label={texts.search.label}
          aria-autocomplete="list"
          aria-expanded={expanded}
          aria-controls="search-results"
          aria-activedescendant={expanded ? optionId(active) : undefined}
          placeholder=" "
          autocomplete="off"
          autocorrect="off"
          autocapitalize="off"
          spellcheck={false}
          enterkeyhint="search"
          value={typed}
          onInput={({ currentTarget }) => type(currentTarget.value)}
          onClick={() => setOpen(true)}
          onKeyDown={press}
        />
        <span class="search-hint" aria-hidden="true">
          <span>{texts.search.label}</span>
          <span>{texts.search.short}</span>
        </span>
      </div>
      <div class={results ? 'search-panel glass' : 'search-panel'}>
        {/* Always there, because a screen reader says only what changes in it. */}
        <p class={expanded ? 'only-spoken' : undefined} role="status">
          {expanded ? counted(language, texts.search.results, results.length) : results && texts.search.noResult}
        </p>
        {expanded && (
          <ul
            id="search-results"
            role="listbox"
            aria-label={texts.search.label}
            tabIndex={-1}
            // Keeps the focus in the field.
            onMouseDown={(event) => event.preventDefault()}
          >
            {results.map(({ place, otherName }, at) => (
              <li key={place} id={optionId(at)} role="option" aria-selected={at === active} onClick={() => choose(at)}>
                <span>{names!.name[place]}</span>
                <small>
                  {[
                    names!.communes[place]!.map((commune) => names!.words.communes[commune]).join(', '),
                    otherName && texts.search.otherName.replace('{name}', otherName),
                    names!.x[place] === null && texts.notOnMap,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
