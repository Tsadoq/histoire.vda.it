import { useLayoutEffect, useRef } from 'preact/hooks';
import type { Language } from '../languages';
import { counted, written } from '../number';
import CloseButton from './CloseButton';
import ColourChoice from './ColourChoice';
import type { Paint } from './colours';
import { useCloseOnEscape } from './closing';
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
import Icon from './Icon';
import type { openState } from './state';
import './Panel.css';
import './FilterButtons.css';

interface Props {
  state: ReturnType<typeof openState>;
  names: FilterNames;
  language: Language;
  texts: FilterTexts;
  paint: Paint;
}

/** The themes that the row offers also when they are not chosen. */
const rowThemes = [
  'animal',
  'water',
  'plant',
  'saint_or_religious',
  'person',
  'colour_or_appearance',
  'rock_or_soil',
  'event_or_legend',
  'climate_or_exposure',
  'unknown',
];

const staysInRow = (group: Group, value: string) => group === 'themes' && rowThemes.includes(value);

/** The filter as buttons: a row with some themes and what is chosen, and a panel with every value. */
export default function FilterButtons({ state, names, language, texts, paint }: Props) {
  const opener = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);

  const choice = state.get();
  const open = choice.panel === 'filter';
  const counts = countValues(names, choice);
  const number = filterNames(names, choice).length;
  const chosen = groups.flatMap((group) => choice[group].map((value) => ({ group, value })));

  const { filter, close: closeText } = texts.names;
  const labels = valueTexts(texts);

  const focusOpener = () => opener.current!.focus({ preventScroll: true });
  const close = () => {
    state.set({ panel: undefined });
    focusOpener();
  };

  useCloseOnEscape(open, close);
  useLayoutEffect(() => {
    if (open) panel.current!.focus({ preventScroll: true });
  }, [open]);

  const valueButton = (group: Group, value: string, place: 'row' | 'panel') => {
    const pressed = choice[group].includes(value);
    const count = counts[group][value] ?? 0;
    // Not `disabled`, which would take the focus away from a value that has just been removed.
    const empty = !pressed && !count;
    const press = () => {
      if (empty) return;
      state.set(flip(choice, group, value));
      if (place === 'row' && pressed && !staysInRow(group, value)) focusOpener();
    };
    return (
      <button
        key={`${group} ${value}`}
        class="filter-value"
        style={paint(group, value)}
        aria-pressed={pressed}
        aria-disabled={empty || undefined}
        onClick={press}
      >
        {labels[group][value]!.name}
        {place === 'panel' && <small> {written(language, count)}</small>}
        {place === 'row' && pressed && <span aria-hidden="true">×</span>}
      </button>
    );
  };

  return (
    <>
      <div class="filter-bar">
        <div class="filter-row">
          <button
            ref={opener}
            class="filter-open"
            aria-haspopup="dialog"
            aria-expanded={open}
            onClick={() => (open ? close() : state.set({ panel: 'filter' }))}
          >
            <Icon
              path="M2 6h8.8a2.2 2.2 0 1 0 4.4 0a2.2 2.2 0 1 0-4.4 0M15.2 6H18M2 14h2.8a2.2 2.2 0 1 0 4.4 0a2.2 2.2 0 1 0-4.4 0M9.2 14H18"
              size={18}
            />
            {filter.open}
            {chosen.length > 0 && <b> {chosen.length}</b>}
          </button>
          {chosen
            .filter(({ group, value }) => !staysInRow(group, value))
            .map(({ group, value }) => valueButton(group, value, 'row'))}
          {rowThemes.map((theme) => valueButton('themes', theme, 'row'))}
        </div>
        <div class="filter-line glass">
          <FilterCount number={number} language={language} texts={filter} />
          {chosen.length > 0 && !open && (
            <button
              onClick={() => {
                state.set(nothing);
                focusOpener();
              }}
            >
              {filter.showAll}
            </button>
          )}
        </div>
      </div>
      {open && (
        <section ref={panel} class="side-panel filter-panel glass" role="dialog" aria-labelledby="filter-title" tabIndex={-1}>
          <header>
            <h2 id="filter-title">{filter.title}</h2>
            <CloseButton label={closeText} onClick={close} />
          </header>
          <div class="filter-groups">
            <ColourChoice state={state} texts={texts.names} />
            {groups.map((group) => (
              <div key={group} role="group" aria-labelledby={`filter-${group}`}>
                <h3 id={`filter-${group}`}>{filter.headings[group]}</h3>
                <div class="filter-values">
                  {Object.keys(labels[group]).map((value) => valueButton(group, value, 'panel'))}
                </div>
              </div>
            ))}
          </div>
          <footer>
            <button aria-disabled={!chosen.length || undefined} onClick={() => state.set(nothing)}>
              {filter.showAll}
            </button>
            <button class="filter-show" onClick={close}>
              {counted(language, filter.show, number)}
            </button>
          </footer>
        </section>
      )}
    </>
  );
}
