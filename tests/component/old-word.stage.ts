// Runs in the browser: the component by itself, and its animations with a clock that only the test moves.
import { h, render } from 'preact';
import OldWord from '../../src/names/OldWord';

export type Props = Parameters<typeof OldWord>[0];

interface Letter {
  letter: string;
  left: number;
  top: number;
  height: number;
  font: string;
}

let box: HTMLElement;
let first: Range[] = [];

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));
const animations = () => box.getAnimations({ subtree: true });

/** How much of an element shows through what fades it or its parents. */
function opacityOf(element: Element) {
  let opacity = 1;
  for (let at: Element | null = element; at; at = at.parentElement) opacity *= Number(getComputedStyle(at).opacity);
  return opacity;
}

/** The letters that a visitor sees, each as the place in the text where it stands. */
function seenLetters() {
  const letters: Range[] = [];
  const texts = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const text = texts.currentNode as Text;
    if (opacityOf(text.parentElement!) < 0.5) continue;
    // An accent that is a character of its own belongs to its letter.
    for (const { index, segment } of new Intl.Segmenter().segment(text.data)) {
      const letter = new Range();
      letter.setStart(text, index);
      letter.setEnd(text, index + segment.length);
      const { x, y, width, height } = letter.getBoundingClientRect();
      // What is cut off, as text for screen readers only, is not found where it stands.
      const isThere = document.elementsFromPoint(x + width / 2, y + height / 2).includes(text.parentElement!);
      if (letter.toString().trim() && isThere) letters.push(letter);
    }
  }
  return letters;
}

const placesOf = (letters: Range[]): Letter[] =>
  letters.map((letter) => {
    const { left, top, height } = letter.getBoundingClientRect();
    const { font } = getComputedStyle(letter.startContainer.parentElement!);
    return { letter: letter.toString(), left, top, height, font };
  });

function stopClock() {
  for (const animation of animations()) {
    animation.pause();
    animation.currentTime = 0;
  }
}

/**
 * Shows the component, or gives the one on the page these props, and stops its clock at the first frame.
 * `narrow` is the width of the heading's space where it is not the usual one.
 */
export async function show(props: Props, narrow?: number) {
  if (!box) {
    const main = document.querySelector('main')!;
    // A letter is found where it stands even if it lets clicks through.
    main.innerHTML = '<style>h2 { font: inherit } h2 * { pointer-events: auto !important }</style><div></div>';
    box = main.querySelector('div')!;
    await document.fonts.ready;
  }
  // The sizes of a card, and the width that it leaves beside the button that closes it.
  const isLong = props.name.length > 13;
  const [width, size] = innerWidth > 860 ? [390, isLong ? 36 : 54] : [316, isLong ? 29 : 40];
  box.style.cssText = `width: ${narrow ?? width}px; font: 600 ${size}px/1 var(--font-geologica); letter-spacing: -0.05em; text-wrap: balance; overflow-wrap: anywhere`;

  render(h(OldWord, props), box);
  // Before the first frame, which can take long to come.
  stopClock();
  await nextFrame();
  first = seenLetters();
  return placesOf(first);
}

/** How long it takes until nothing moves any more, in milliseconds. */
export const endTime = () =>
  Math.max(...animations().map(({ effect }) => Number(effect!.getComputedTiming().endTime)));

/** Moves the clock to a share of the whole time and says where the letters of the first frame are then. */
export function moveTo(share: number) {
  const time = share * endTime();
  for (const animation of animations()) animation.currentTime = time;
  return placesOf(first);
}

/** The colours that the letters of the first frame have now. */
export const colours = () => [
  ...new Set(first.map(({ startContainer }) => getComputedStyle(startContainer.parentElement!).color)),
];

export const finish = () => animations().forEach((animation) => animation.finish());

export const seen = () => placesOf(seenLetters());

/** How many animations there are once everything that a change can start has started. */
export async function countAnimations() {
  for (let frame = 0; frame < 5; frame++) await nextFrame();
  return animations().length;
}

/** The right edge of what is seen, and of the space for it. */
export const edges = () => ({
  seen: Math.max(...seenLetters().map((letter) => letter.getBoundingClientRect().right)),
  space: box.getBoundingClientRect().right,
});
