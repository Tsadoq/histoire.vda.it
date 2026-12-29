import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Language } from '../languages';
import { counted } from '../number';
import type { Texts } from '../texts';
import CloseButton from './CloseButton';
import { useCloseOnEscape } from './closing';
import Icon from './Icon';
import type { openState } from './state';
import './Panel.css';
import './NameList.css';

interface Props {
  state: Pick<ReturnType<typeof openState>, 'get' | 'set'>;
  /** The columns of `names.json` that the rows show. */
  names: {
    id: string[];
    name: string[];
    kind: number[];
    communes: number[][];
    words: { kind: (keyof Texts['kinds'])[]; communes: string[] };
  };
  /** The places that match the filter, as indexes in the columns. */
  shown: number[];
  language: Language;
  texts: Pick<Texts, 'kinds'> & { names: Pick<Texts['names'], 'list' | 'filter' | 'close'> };
}

const initialOf = (name: string) => name.normalize('NFD')[0]!.toUpperCase();

/** The button that opens the list of names, and the list. The parent draws it again after every change of the state. */
export default function NameList(props: Props) {
  const { state, texts } = props;
  const opener = useRef<HTMLButtonElement>(null);
  const { name, panel } = state.get();
  const isOpen = panel === 'list';
  /** The name whose card was open when the visitor asked for the list, which then lies over that card. */
  const [covered, setCovered] = useState<string>();

  const close = () => {
    state.set({ panel: undefined });
    opener.current!.focus();
  };

  useCloseOnEscape(isOpen, close);

  return (
    <>
      <button
        ref={opener}
        class="list-open"
        aria-expanded={isOpen}
        onClick={() => {
          setCovered(name);
          state.set({ panel: isOpen ? undefined : 'list' });
        }}
      >
        <Icon path="M7 5h10M7 10h10M7 15h10M3 5h.01M3 10h.01M3 15h.01" size={18} />
        <span class="only-spoken">{texts.names.list.open}</span>
      </button>
      {isOpen && (
        <OpenList {...props} close={close} isOverCard={!!name && name === covered} uncover={() => setCovered(undefined)} />
      )}
    </>
  );
}

interface OpenProps extends Props {
  close: () => void;
  isOverCard: boolean;
  uncover: () => void;
}

function OpenList({ state, names, shown, language, texts, close, isOverCard, uncover }: OpenProps) {
  const { list, filter } = texts.names;

  const sorted = useMemo(() => {
    const { compare } = new Intl.Collator('fr');
    return names.name.map((_, place) => place).sort((a, b) => compare(names.name[a]!, names.name[b]!));
  }, [names]);

  const matching = new Set(shown);
  const matches = sorted.filter((place) => matching.has(place));
  // Stays the same array while the same names match, whatever array the parent gives.
  const order = useMemo(() => matches, [matches.join()]);

  const letters = useMemo(() => {
    const initialsOf = (places: number[]) => places.map((place) => initialOf(names.name[place]!));
    const initials = initialsOf(order);
    // Every letter keeps its place, also one without a match.
    return [...new Set(initialsOf(sorted))].map((letter) => ({ letter, at: initials.indexOf(letter) }));
  }, [sorted, order]);

  const { scroller, rows, built, gaps, total, active, setActive, pageFrom, goTo, follow } = useRows(order);

  const press = (event: KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const to = {
      ArrowDown: active + 1,
      ArrowUp: active - 1,
      PageDown: pageFrom(active, 1),
      PageUp: pageFrom(active, -1),
      Home: 0,
      End: order.length - 1,
    }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    goTo(Math.max(0, Math.min(to, order.length - 1)), 'nearest');
  };

  return (
    <div class={`side-panel list-panel glass${isOverCard ? ' over-card' : ''}`} role="dialog" aria-labelledby="list-title">
      <header>
        <h2 id="list-title">{list.title}</h2>
        <p>{order.length ? counted(language, filter.count, order.length) : filter.noMatch}</p>
        <CloseButton label={texts.names.close} onClick={close} />
      </header>
      <div class="list-content">
        <div class="list-rows" ref={scroller} onScroll={follow}>
          {/* Without its bullets it would be no list to Safari. */}
          <ul role="list" ref={rows} style={{ height: `${total}px` }} onKeyDown={press}>
            {built.map((at, index) => {
              const place = order[at]!;
              const id = names.id[place]!;
              const communes = names.communes[place]!.map((commune) => names.words.communes[commune]).join(', ');
              const kind = texts.kinds[names.words.kind[names.kind[place]!]!].name;
              return (
                <li
                  key={place}
                  aria-posinset={at + 1}
                  aria-setsize={order.length}
                  style={{ marginTop: `${gaps[index]}px` }}
                >
                  <button
                    tabIndex={at === active ? 0 : -1}
                    aria-current={id === state.get().name ? 'true' : undefined}
                    onFocus={() => setActive(place)}
                    onClick={({ currentTarget }) => {
                      // Safari gives a button no focus when it is clicked, and the card gives it back when it closes.
                      currentTarget.focus();
                      uncover();
                      state.set({ name: id });
                    }}
                  >
                    <span>{names.name[place]}</span>
                    <small>{communes ? `${communes} · ${kind}` : kind}</small>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
        <div class="list-letters" role="group" aria-label={list.letters}>
          {letters.map(({ letter, at }) => (
            <button key={letter} disabled={at < 0} onClick={() => goTo(at, 'start')}>
              {letter}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * Builds only the rows near the visible part, and the one that Tab reaches. The others leave the room that they took
 * when they were built last, or that of one line of each text if they never were.
 */
function useRows(order: number[]) {
  const scroller = useRef<HTMLDivElement>(null);
  const rows = useRef<HTMLUListElement>(null);
  /** The scrolled place, in steps, so that most movements of the list draw nothing. */
  const [top, setTop] = useState(0);
  const moveTo = (top: number) => setTop(Math.round(top / 300) * 300);
  /** How far the rows stand above their places, so that the names in sight stay where they are. */
  const shift = useRef(0);
  const rest = useRef(0);
  const topInSight = () => scroller.current!.scrollTop + shift.current;
  /** Not while the list moves, because Safari ends a scroll when the program sets its position. */
  const settle = (top = topInSight()) => {
    if (!shift.current) return;
    shift.current = 0;
    rows.current!.style.marginTop = '0';
    scroller.current!.scrollTop = top;
  };
  const follow = () => {
    // Names above the top would be out of reach.
    if (scroller.current!.scrollTop <= 0) settle(0);
    moveTo(topInSight());
    clearTimeout(rest.current);
    rest.current = window.setTimeout(settle, 500);
  };
  const [activePlace, setActive] = useState<number>();
  const [, setDrawing] = useState(0);
  const drawAgain = () => setDrawing((drawing) => drawing + 1);

  const heights = useRef(new Map<number, number>()).current;
  /** A row to scroll to, once the rows around it have their heights. */
  const goal = useRef<{ at: number; block: ScrollLogicalPosition } | undefined>(undefined);

  const heightOf = (at: number) => heights.get(order[at]!) ?? 52;
  const tops = [0];
  order.forEach((_, at) => tops.push(tops[at]! + heightOf(at)));
  const total = tops[order.length]!;

  const active = Math.max(0, order.indexOf(activePlace!));
  const page = Math.max(innerHeight, 600);
  const built = [...order.keys()].filter(
    (at) => at === active || (tops[at + 1]! > top - page && tops[at]! < top + 2 * page),
  );
  const gaps = built.map((at, index) => tops[at]! - (index ? tops[built[index - 1]! + 1]! : 0));

  /** The farthest row below or above a row that still shows together with it. */
  const pageFrom = (from: number, step: 1 | -1) => {
    const fits = (to: number) =>
      to in order && tops[Math.max(from, to) + 1]! - tops[Math.min(from, to)]! <= scroller.current!.clientHeight;
    let to = from + step;
    while (fits(to + step)) to += step;
    return to;
  };

  const goTo = (at: number, block: ScrollLogicalPosition) => {
    setActive(order[at]);
    goal.current = { at, block };
    moveTo(tops[at]!);
    drawAgain();
  };

  useLayoutEffect(() => {
    settle();
    scroller.current!.scrollTop = 0;
  }, [order]);

  useLayoutEffect(() => {
    const top = topInSight();
    let hasChanged = false;
    let grownAbove = 0;
    built.forEach((at, index) => {
      const { height } = rows.current!.children[index]!.getBoundingClientRect();
      const grown = height - heightOf(at);
      if (Math.abs(grown) < 0.1) return;
      hasChanged = true;
      if (tops[at]! < top) grownAbove += grown;
      heights.set(order[at]!, height);
    });

    if (hasChanged) {
      shift.current += grownAbove;
      rows.current!.style.marginTop = `${-shift.current}px`;
      drawAgain();
      return;
    }
    if (goal.current) {
      const { at, block } = goal.current;
      goal.current = undefined;
      settle();
      const row = rows.current!.children[built.indexOf(at)];
      row?.querySelector('button')!.focus({ preventScroll: true });
      row?.scrollIntoView({ block });
    }
    follow();
  });

  useLayoutEffect(() => {
    // Names take other numbers of lines in another width.
    const observer = new ResizeObserver(drawAgain);
    observer.observe(scroller.current!);
    return () => {
      observer.disconnect();
      clearTimeout(rest.current);
    };
  }, []);

  return { scroller, rows, built, gaps, total, active, setActive, pageFrom, goTo, follow };
}
