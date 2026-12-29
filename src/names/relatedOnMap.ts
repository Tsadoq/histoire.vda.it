import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import type { Part } from '../map/fit';
import type { NamesMap } from '../map/map';
import type { ShownName } from '../map/points';
import { startTop } from '../map/view';
import type { Related } from './related';

/** That of the arcs. */
const red = '#c8102e';

/**
 * Lets the open name and those related to it stand out, in red when they come from the same word. With a chosen value
 * the colours tell the values, and only the arcs are red.
 */
export function markRelated(
  names: ShownName[],
  open: string | undefined,
  related: Related | undefined,
  isFiltered = false,
): ShownName[] {
  if (!related) return names;
  const marked = new Set([open, ...related.names]);
  const colour = related.reason === 'sameWord' && !isFiltered && { colour: red };
  return names.map((name) =>
    marked.has(name.id) ? { ...name, ...colour, isRelated: true } : { ...name, isRelated: false },
  );
}

/**
 * Joins the open name with those from the same word, and flies to where all the related ones show, again when another
 * part of the map becomes free. `names` are all that have a position, `map` is there once it is drawn.
 */
export function useRelatedOnMap(
  map: NamesMap | undefined,
  names: readonly ShownName[] | null | undefined,
  open: string | undefined,
  related: Related | undefined,
) {
  // Kept when the browser drops the drawing, or its return would take the visitor back to where the flight ended.
  const drawn = useRef(map);
  drawn.current ??= map;
  const kept = related && drawn.current;
  const start = kept && names!.find(({ id }) => id === open);
  const others = kept ? names!.filter(({ id }) => related.names.includes(id)) : [];

  useLayoutEffect(() => {
    if (!kept) return;
    kept.join(start && related.reason === 'sameWord' ? others.map((other) => [start, other]) : []);
    return () => kept.join([]);
  }, [kept, related]);
  useFreePart(kept, (part) => kept!.flyToAll(start ? [start, ...others] : others, part), [kept, related]);
}

/** Calls `fly` with the free part of the map, and again when another part becomes free. New `inputs` begin anew. */
export function useFreePart(map: NamesMap | undefined, fly: (part: Part) => void, inputs: readonly unknown[]) {
  const observer = useRef<ResizeObserver | undefined>(undefined);

  // Not `useEffect`, which ends the old one so late that it would still answer to a card that has just closed.
  useLayoutEffect(() => {
    if (!map) return;
    let before = Infinity;
    observer.current = new ResizeObserver(() => {
      const { part, hasRoom } = freePart();
      // A panel that leaves no room beside the card changes nothing, also when it closes.
      if (!hasRoom && before < Infinity) return;
      const area = areaOf(part);
      // When a panel closes, a visitor who has moved the map stays where they are.
      if (area < before || (area > before && !map.isMoved())) fly(part);
      before = area;
    });
    return () => {
      observer.current!.disconnect();
      observer.current = undefined;
    };
  }, inputs);

  // Every change can bring something new over the map. The observer calls back for each, once it has its size. The buttons
  // of the map only go and come back with the drawing.
  useEffect(() => {
    const elements = document.querySelectorAll('canvas.map, .filter-row, .glass:not(.map-buttons)');
    for (const element of elements) observer.current?.observe(element);
  });
}

/** What the filter, the card, the buttons and an open panel leave free of the map, without those that leave no room. */
function freePart() {
  const { offsetWidth: right, offsetHeight: bottom } = document.querySelector<HTMLElement>('canvas.map')!;
  const boxes = [...document.querySelectorAll<HTMLElement>('.glass, .filter-row')]
    .filter((element) => getComputedStyle(element).visibility === 'visible')
    .map(boxOf)
    .sort((a, b) => areaOf(b) - areaOf(a));
  let part: Part = { left: 0, top: startTop, right, bottom };
  let hasRoom = true;
  for (const box of boxes) {
    const rest = leaveOut(part, box);
    hasRoom &&= !!rest;
    part = rest ?? part;
  }
  return { part, hasRoom };
}

/** Where an element comes to rest: a card can be on its way in, which moves what the browser gives as its box. */
function boxOf(element: HTMLElement): Part {
  let [left, top] = [0, 0];
  for (let at: Element | null = element; at instanceof HTMLElement; at = at.offsetParent) {
    left += at.offsetLeft;
    top += at.offsetTop;
  }
  return { left, top, right: left + element.offsetWidth, bottom: top + element.offsetHeight };
}

const areaOf = ({ left, top, right, bottom }: Part) => (right - left) * (bottom - top);

/** Pixels in each direction under which a part is too small for a group of names. */
const least = 80;

/** The largest part above, below or beside a box, if one has room for the names. */
function leaveOut(part: Part, box: Part): Part | undefined {
  const rests = [
    { ...part, top: Math.max(part.top, box.bottom) },
    { ...part, right: Math.min(part.right, box.left) },
    { ...part, bottom: Math.min(part.bottom, box.top) },
    { ...part, left: Math.max(part.left, box.right) },
  ].filter((rest) => rest.right - rest.left >= least && rest.bottom - rest.top >= least);
  return rests.sort((a, b) => areaOf(b) - areaOf(a))[0];
}
