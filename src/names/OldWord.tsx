import { useLayoutEffect, useRef } from 'preact/hooks';
import './OldWord.css';

interface Props {
  word?: string;
  name: string;
  /** The sentence that screen readers hear, with `{word}` and `{name}`. */
  text: string;
}

const longestWord = 22;

/** The letters of a text, each with its accents. */
const lettersOf = (text: string) => text.match(/\P{M}\p{M}*/gu) ?? [];

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** The first of several old words, without what stands in brackets after it. */
const firstOf = (word: string) => word.split(/[/,;([+]/)[0]!.replaceAll('*', '').trim();

/** Which letter of the old word becomes which letter of the name: the letters that both share, in order. */
function shared(word: string, name: string) {
  // One letter for each element on the screen, as long as the accents are left out.
  const from = plain(word);
  const to = plain(name);
  // A word that stands whole in the name stays in one piece.
  const whole = to.indexOf(from);
  if (whole >= 0) return new Map([...from].map((_, i) => [i, whole + i]));

  // For what is left of both from here on: the most pairs of one letter each.
  const best = Array.from({ length: from.length + 1 }, () => new Array<[number, number][]>(to.length + 1).fill([]));
  for (let i = from.length; i--; ) {
    for (let j = to.length; j--; ) {
      const [without, later] = [best[i + 1]![j]!, best[i]![j + 1]!];
      best[i]![j] =
        from[i] === to[j] ? [[i, j], ...best[i + 1]![j + 1]!] : without.length >= later.length ? without : later;
    }
  }
  return new Map(best[0]![0]);
}

/** One element for each letter, and lines that break only at a space or after a hyphen. */
const inLetters = (text: string) =>
  text.split(/(?<=[ -])/).map((part) => (
    <span class="old-word-part">
      {lettersOf(part).map((letter) => (
        <i>{letter}</i>
      ))}
    </span>
  ));

/**
 * The heading of a card: the old word of the name turns letter by letter into the name of today,
 * once. A new `key` lets it turn again.
 */
export default function OldWord({ word = '', name, text }: Props) {
  const today = useRef<HTMLSpanElement>(null);
  const before = useRef<HTMLSpanElement>(null);
  const first = firstOf(word);
  const old = plain(first) === plain(name) ? '' : first;

  useLayoutEffect(() => {
    if (!old || lettersOf(old).length > longestWord || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const ghost = before.current!;
    const from = [...ghost.querySelectorAll('i')];
    const to = [...today.current!.querySelectorAll('i')];

    ghost.hidden = false;
    const space = ghost.parentElement!.getBoundingClientRect().width;
    const scale = Math.min(1, space / ghost.getBoundingClientRect().width);
    ghost.style.transform = `scale(${scale})`;

    const pairs = shared(old, name);
    const taken = new Set(pairs.values());
    const timing = { duration: 700, delay: 750, easing: 'cubic-bezier(.3,.8,.2,1)', fill: 'both' } as const;

    const arriving = to.map((letter, at) =>
      letter.animate([{ opacity: 0 }, { opacity: 0, offset: taken.has(at) ? 0.97 : 0.45 }, { opacity: 1 }], timing),
    );
    const leaving = from.map((letter, at) => {
      const target = pairs.get(at);
      if (target === undefined) {
        return letter.animate([{ opacity: 1 }, { opacity: 0, transform: 'translateY(.25em)' }], {
          ...timing,
          duration: 350,
        });
      }
      const start = letter.getBoundingClientRect();
      const end = to[target]!.getBoundingClientRect();
      const way = `${(end.left - start.left) / scale}px, ${(end.top - start.top) / scale}px`;
      return letter.animate(
        [{ transform: 'none' }, { transform: `translate(${way}) scale(${1 / scale})`, color: 'var(--ink)' }],
        timing,
      );
    });

    // The letters of the name are the last to arrive.
    arriving[0]!.onfinish = () => {
      for (const animation of [...arriving, ...leaving]) animation.cancel();
      ghost.hidden = true;
    };
  }, []);

  if (!old) return <h2>{name}</h2>;

  return (
    <h2>
      <span class="only-spoken">{text.replace('{word}', old).replace('{name}', name)}</span>
      <span class="old-word-seen" aria-hidden="true">
        <span ref={today}>{inLetters(name)}</span>
        <span class="old-word-before" ref={before} hidden>
          {inLetters(old)}
        </span>
      </span>
    </h2>
  );
}
