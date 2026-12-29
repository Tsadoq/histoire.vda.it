import type { ComponentChildren } from 'preact';
import { useRef } from 'preact/hooks';
import type { Texts } from '../texts';
import type { Explanation } from './explanations';
import Icon from './Icon';
import './Steps.css';

interface Props {
  explanations: Explanation[];
  /** The one that the visitor stepped to last, from 0. */
  number: number;
  isDisputed: boolean;
  choose: (number: number) => void;
  /** Draws one, by its number. */
  show: (number: number) => ComponentChildren;
  texts: Texts['names']['card'];
}

/**
 * The explanations of a name, one at a time. Where the sources disagree, the groups of those that say the same stand
 * beside or below each other, each with one at a time.
 */
export default function Steps({ explanations, number, isDisputed, choose, show, texts }: Props) {
  /** What each group shows, also while the chosen one is in another. */
  const shownInGroup = useRef<number[]>([]);
  const all = explanations.map((_, at) => at);
  const groups = isDisputed ? [...new Set(explanations.map(({ group }) => group!))] : [];

  const oneOf = (among: number[], shown: number) => {
    const at = among.indexOf(shown);
    const button = (to: number | undefined, label: string, path: string) => (
      <button
        aria-label={label}
        // A button with `disabled` would lose the focus at the first or last step.
        aria-disabled={to === undefined || undefined}
        onClick={({ currentTarget }) => {
          if (to === undefined) return;
          // A key also presses a button that was scrolled out of sight, and the next text starts below it.
          currentTarget.scrollIntoView({ block: 'nearest' });
          choose(to);
        }}
      >
        <Icon path={path} />
      </button>
    );
    return (
      <>
        {among.length > 1 && (
          <div class="card-steps">
            {button(among[at - 1], texts.previous, 'M12 4l-6 6 6 6')}
            <span>{texts.position.replace('{number}', String(at + 1)).replace('{total}', String(among.length))}</span>
            {button(among[at + 1], texts.next, 'M8 4l6 6-6 6')}
          </div>
        )}
        {show(shown)}
      </>
    );
  };

  // Some may be left out, and with them all but one group.
  if (groups.length < 2) return oneOf(all, number);

  shownInGroup.current[explanations[number]!.group!] = number;
  return (
    <>
      <p class="card-note">{texts.sourcesDisagree}</p>
      {/* Without its bullets it would be no list to Safari. */}
      <ul role="list" class="card-groups" aria-label={texts.sourcesDisagree}>
        {groups.map((group) => {
          const among = all.filter((at) => explanations[at]!.group === group);
          return <li key={group}>{oneOf(among, shownInGroup.current[group] ?? among[0]!)}</li>;
        })}
      </ul>
    </>
  );
}
