import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { Language } from '../languages';
import { written } from '../number';
import CloseButton from './CloseButton';
import ColourChoice from './ColourChoice';
import type { Paint } from './colours';
import { useCloseOnEscape, useCloseOutside } from './closing';
import {
  countValues,
  filterNames,
  flip,
  groups,
  nothing,
  valueTexts,
  type FilterNames,
  type FilterTexts,
  type Group,
} from './filter';
import FilterCount from './FilterCount';
import Icon, { cross } from './Icon';
import { sentenceOf, type Word } from './sentence';
import type { openState } from './state';
import './FilterSentence.css';

interface Props {
  state: ReturnType<typeof openState>;
  names: FilterNames;
  language: Language;
  texts: FilterTexts;
  paint: Paint;
}

const wordId = (group: Group, at: number) => `sentence-${group}-${at}`;
const optionId = (at: number) => `sentence-option-${at}`;

/** Safari would begin a line with a comma or full stop that stands behind a button, so these stay with their word. */
const markAtStart = /^[,.]/;

const capitalised = (text: string) => text[0]!.toUpperCase() + text.slice(1);

/** The filter as a sentence, in which each marked word opens a list of the values that can take its place. */
export default function FilterSentence({ state, names, language, texts, paint }: Props) {
  const area = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  /** The word whose list is open, by its place among the words of its group. */
  const [opener, setOpener] = useState<{ group: Group; at: number }>();
  /** Where the keyboard is in the list. */
  const [active, setActive] = useState(0);

  const choice = state.get();
  const counts = countValues(names, choice);
  const { filter, close: closeText } = texts.names;
  const values = valueTexts(texts);
  const open = choice.panel === 'filter' ? opener : undefined;
  const lastOf = (group: Group) => Math.max(0, state.get()[group].length - 1);

  // The first option takes back every choice of the group.
  const options = open && [
    { value: undefined, text: filter.sentence.any[open.group], count: undefined, chosen: !choice[open.group].length, empty: false },
    ...Object.entries(values[open.group]).map(([value, { inSentence }]) => {
      const count = counts[open.group][value] ?? 0;
      const chosen = choice[open.group].includes(value);
      return { value, text: inSentence, count, chosen, empty: !chosen && !count };
    }),
  ];

  /** With fewer values than before, the last word that is left. */
  const wordOf = ({ group, at }: { group: Group; at: number }) =>
    document.getElementById(wordId(group, Math.min(at, lastOf(group))))!;

  const close = () => {
    state.set({ panel: undefined });
    wordOf(opener!).focus();
  };

  const openList = ({ group, value }: Word, at: number) => {
    setOpener({ group, at });
    setActive(value ? Object.keys(values[group]).indexOf(value) + 1 : 0);
    state.set({ panel: 'filter' });
  };

  const choose = (at: number) => {
    const { group } = open!;
    const { value, chosen, empty } = options![at]!;
    setActive(at);
    if (empty) return;
    // The word of a new value takes over the list, and so comes into sight.
    if (value && !chosen) setOpener({ group, at: choice[group].length });
    state.set(value ? flip(choice, group, value) : { [group]: [] });
  };

  useLayoutEffect(() => {
    if (open) document.getElementById(optionId(active))!.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  // Not `useEffect`, which can come after the next key.
  useLayoutEffect(() => {
    if (!open) return;
    list.current!.focus({ preventScroll: true });
    wordOf(open).scrollIntoView({ block: 'nearest' });
  }, [open]);

  useCloseOnEscape(!!open, close);
  useCloseOutside(!!open, area, () => state.set({ panel: undefined }));

  const press = (event: KeyboardEvent) => {
    const last = options!.length - 1;
    const to = { ArrowDown: active + 1, ArrowUp: active - 1, Home: 0, End: last }[event.key];
    if (to !== undefined) setActive(Math.max(0, Math.min(to, last)));
    else if (event.key === 'Enter' || event.key === ' ') {
      // A key that is held down since it opened the list chooses nothing.
      if (!event.repeat) choose(active);
    } else return;
    event.preventDefault();
  };

  const wordButton = (word: Word, mark: string | undefined) => {
    const { group, value, text } = word;
    const at = value ? choice[group].indexOf(value) : 0;
    const expanded = open?.group === group && Math.min(open.at, lastOf(group)) === at;
    return (
      <span
        key={wordId(group, at)}
        class={value ? 'sentence-word chosen' : 'sentence-word'}
        style={value && paint(group, value)}
      >
        <button
          id={wordId(group, at)}
          class="sentence-open"
          aria-haspopup="listbox"
          aria-expanded={expanded}
          onClick={() => (expanded ? close() : openList(word, at))}
        >
          {text}
          {/* Inside, because a word of two lines makes its button as wide as the line. */}
          {!value && <span aria-hidden="true">{mark}</span>}
        </button>
        {value && (
          <button
            class="sentence-remove"
            aria-label={filter.remove.replace('{value}', values[group][value]!.name)}
            onClick={() => {
              state.set(flip(choice, group, value));
              wordOf({ group, at }).focus();
            }}
          >
            <Icon path={cross} size={16} />
          </button>
        )}
        {value && mark}
      </span>
    );
  };

  const pieces = sentenceOf(texts, choice);

  return (
    <div ref={area} class="sentence-area">
      <div class="sentence glass">
        <p>
          {pieces.map((piece, at) => {
            if (typeof piece === 'string') return piece.replace(markAtStart, '');
            const next = pieces[at + 1];
            return wordButton(piece, typeof next === 'string' ? markAtStart.exec(next)?.[0] : undefined);
          })}
        </p>
        <div class="sentence-foot">
          <FilterCount number={filterNames(names, choice).length} language={language} texts={filter} />
          {groups.some((group) => choice[group].length) && (
            <button
              onClick={() => {
                state.set(nothing);
                wordOf({ group: 'kinds', at: 0 }).focus();
              }}
            >
              {filter.showAll}
            </button>
          )}
        </div>
      </div>
      {open && (
        <section class="sentence-list glass">
          <header>
            <h2 id="sentence-list-title">{filter.headings[open.group]}</h2>
            <CloseButton label={closeText} onClick={close} />
          </header>
          {/* In a low window both scroll together, or the options would have too little room. */}
          <div class="sentence-options">
            <ColourChoice state={state} texts={texts.names} />
            <ul
              ref={list}
              role="listbox"
              aria-labelledby="sentence-list-title"
              aria-multiselectable
              aria-activedescendant={optionId(active)}
              tabIndex={0}
              onKeyDown={press}
            >
              {options!.map(({ value, text, count, chosen, empty }, at) => (
                <li
                  key={value}
                  id={optionId(at)}
                  class={at === active ? 'active' : undefined}
                  role="option"
                  aria-selected={chosen}
                  aria-disabled={empty || undefined}
                  onClick={() => choose(at)}
                >
                  {capitalised(text)}
                  {count !== undefined && <small> {written(language, count)}</small>}
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}
    </div>
  );
}
