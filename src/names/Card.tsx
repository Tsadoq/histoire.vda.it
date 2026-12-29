import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { Language } from '../languages';
import { written } from '../number';
import type { Texts } from '../texts';
import CloseButton from './CloseButton';
import { useExplanations, type Explanation } from './explanations';
import Failed from './Failed';
import OldWord from './OldWord';
import type { openState, State } from './state';
import Steps from './Steps';
import './Card.css';

type Kind = keyof Texts['kinds'];

interface Props {
  state: ReturnType<typeof openState>;
  names: {
    id: string[];
    name: string[];
    kind: number[];
    height: (number | null)[];
    status: number[];
    agreement: number[];
    words: { kind: Kind[]; status: string[]; agreement: string[] };
  };
  texts: Pick<Texts, 'names' | 'themes' | 'kinds' | 'languageGroups' | 'noPoint'>;
  language: Language;
  /** Whether the terrain reaches the open name. Missing without a position, and until the map has loaded. */
  hasGround?: boolean;
  /** What the view of the cut shows, where the ground can be opened. */
  cut?: ComponentChildren;
  /** What the view of the related names shows. */
  children?: ComponentChildren;
}

/** The card of the open name. Without one it shows nothing. */
export default function Card(props: Props) {
  const { state, names, texts, cut } = props;
  const [now, setNow] = useState(state.get);
  const { name: id } = now;
  // The map can go while the cut is open, and a step back can ask for one that is not there.
  const view = now.view === 'cut' && !cut ? 'explanation' : now.view;
  const section = useRef<HTMLElement>(null);
  /** What had the focus before the card opened. */
  const before = useRef<HTMLElement>(null);

  // At once, so that no change is missed between the first drawing and an effect.
  useLayoutEffect(
    () =>
      state.subscribe((next) => {
        // While the card still stands: afterwards nobody can tell whether it had the focus, and a browser draws the
        // ring around whatever gets it, also after a tap.
        if (!next.name) returnFocus(section.current, before.current);
        setNow(next);
      }),
    [state],
  );

  const close = () => state.set({ name: undefined });
  const isOpen = !!id;
  useLayoutEffect(() => {
    if (!isOpen) return;
    before.current = document.activeElement as HTMLElement;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.isComposing && !event.defaultPrevented) close();
    };
    // The window hears of a key last, so whatever lies over the card closes first.
    addEventListener('keydown', closeOnEscape);
    return () => removeEventListener('keydown', closeOnEscape);
  }, [isOpen]);

  if (!id) return null;

  const row = names.id.indexOf(id);
  const name = names.name[row]!;
  return (
    <section
      ref={section}
      class={name.length > 13 ? 'card long-name glass' : 'card glass'}
      style={{ '--longest-word': Math.max(...name.split(/[ -]/).map((word) => word.length)) }}
      aria-label={name}
      tabIndex={-1}
      data-view={view}
    >
      <OpenCard key={id} row={row} now={{ ...now, view }} {...props} />
      <CloseButton label={texts.names.close} onClick={close} />
    </section>
  );
}

/** Moves the focus out of the card, or nothing when it is not there. */
function returnFocus(card: HTMLElement | null, before: HTMLElement | null) {
  const isInCard = () => card?.contains(document.activeElement);
  if (!isInCard()) return;
  before?.focus();
  // Nothing had it before, or that is gone.
  if (isInCard()) document.querySelector<HTMLElement>('canvas.map')!.focus();
}

interface OpenProps extends Props {
  /** Where the names have it. */
  row: number;
  now: State;
}

const views = ['explanation', 'related', 'cut'] as const;

function OpenCard({ row, now, state, names, texts, language, hasGround, cut, children }: OpenProps) {
  const { explanation: number, view } = now;
  const { explanations, hasFailed, tryAgain } = useExplanations(names.id[row]!, language);
  const kind = names.words.kind[names.kind[row]!]!;
  const explanation = explanations?.[number];
  const { card } = texts.names;

  return (
    <div class="card-content">
      <div class="card-views" role="group" aria-label={card.views.label}>
        {views.filter((each) => each !== 'cut' || cut).map((each) => (
          <button
            key={each}
            aria-pressed={each === view}
            onClick={({ currentTarget }) => {
              // A screen reader or voice control can press it while the focus is in the filter, which may hide now.
              currentTarget.focus();
              state.set({ view: each });
            }}
          >
            {card.views[each]}
          </button>
        ))}
      </div>
      <OldWord
        // Starts anew with each explanation, and when the first one has come.
        key={explanation ? number : 'none'}
        // An explanation of another name says nothing of how this one came to be.
        word={explanation?.given ? undefined : explanation?.word}
        name={names.name[row]!}
        text={card.oldWord}
      />
      {view === 'cut' && cut}
      <Height names={names} row={row} text={texts.names.cut.height} language={language} now={now} />
      {/* Hidden and not taken away, so that it comes back as the visitor left it. */}
      <div hidden={view !== 'explanation'}>
        <Reason names={names} row={row} texts={texts} hasGround={hasGround} />
        <div aria-live="polite">
          {explanations && (
            <Steps
              explanations={explanations}
              number={number}
              isDisputed={names.words.agreement[names.agreement[row]!] === 'conflicting'}
              choose={(explanation) => state.set({ explanation })}
              show={(at) => <ShownExplanation key={at} explanation={explanations[at]!} kind={kind} texts={texts} />}
              texts={card}
            />
          )}
          {hasFailed && <Failed text={card.failed} again={texts.names.tryAgain} tryAgain={tryAgain} />}
          {!explanations && !hasFailed && <p class="card-message card-loading">{card.loading}</p>}
        </div>
      </div>
      {view === 'related' && children}
    </div>
  );
}

/**
 * Nothing for water, mostly streams and glaciers without a single height. Where the position is not exact, only the view
 * of the cut shows it.
 */
function Height({ names, row, text, language, now: { view } }: Pick<OpenProps, 'names' | 'row' | 'language' | 'now'> & { text: string }) {
  const { height, status, kind, words } = names;
  const isExact = words.status[status[row]!] === 'located';
  const isShown = words.kind[kind[row]!] !== 'water' && (view === 'cut' || (view === 'explanation' && isExact));
  // `names.json` has 0 for a place outside the terrain.
  return isShown && height[row] ? (
    <p class="card-height">{text.replace('{height}', written(language, height[row]))}</p>
  ) : null;
}

/** Says why the name has no point, or else why the ground cannot be opened there. */
function Reason({ names, row, texts, hasGround }: Pick<OpenProps, 'names' | 'row' | 'texts' | 'hasGround'>) {
  const { status, words } = names;
  const noPoint: Record<string, string> = texts.noPoint;
  const reason = noPoint[words.status[status[row]!]!] ?? (hasGround === false && texts.names.cut.outside);
  return reason ? <p class="card-note">{reason}</p> : null;
}

interface ExplanationProps {
  explanation: Explanation;
  kind: Kind;
  texts: Props['texts'];
}

function ShownExplanation({ explanation, kind, texts }: ExplanationProps) {
  const { text, details, theme, languages, source, links, given, note } = explanation;
  const { card, themeLabel, kindLabel, languageLabel } = texts.names;

  return (
    <>
      <p class="card-text">{text}</p>
      {given && <p class="card-note">{card.aboutName.replace('{name}', given)}</p>}
      {note && <p class="card-note">{card.notes[note]}</p>}
      {details !== text && (
        <details>
          <summary>{card.more}</summary>
          <p>{details}</p>
        </details>
      )}
      <dl>
        {theme !== 'unknown' && <Fact label={themeLabel}>{texts.themes[theme].name}</Fact>}
        <Fact label={kindLabel}>{texts.kinds[kind].name}</Fact>
        {languages.length > 0 && (
          <Fact label={languageLabel}>{languages.map((group) => texts.languageGroups[group].name).join(', ')}</Fact>
        )}
        {(source || links.length > 0) && (
          <Fact label={card.source}>
            {source}
            {links.map((link, at) => (
              <a href={link} target="_blank" rel="noopener">
                {links.length > 1 ? `${card.openSource} ${at + 1}` : card.openSource}
              </a>
            ))}
          </Fact>
        )}
      </dl>
    </>
  );
}

const Fact = ({ label, children }: { label: string; children: ComponentChildren }) => (
  <>
    <dt>{label}</dt>
    <dd>{children}</dd>
  </>
);
