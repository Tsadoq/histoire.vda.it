import type { Point } from './camera';
import { isSeen, project, type Places, type Sight } from './points';
import type { Surface } from './surface';
import { smallScreen, startTop } from './view';

type Box = readonly [left: number, top: number, right: number, bottom: number];

/** Pixels that stay free around a name. */
const gap = 4;
const lineHeight = 1.3;

/** The box, moved into the picture; the window may have become smaller since a name stood there. */
function moveInside([left, top, right, bottom]: Box, width: number, height: number): Box {
  const [long, high] = [right - left, bottom - top];
  const x = Math.max(gap, Math.min(width - gap - long, left));
  const y = Math.max(gap, Math.min(height - gap - high, top));
  return [x, y, x + long, y + high];
}

/**
 * Writes names beside their points into `layer`, which covers the canvas and gives the font. `overMap` is the selector
 * of what lies over the map, such as buttons, panels and the credit, where a name would be cut. `changed` is called when
 * the names need another look.
 *
 * With `choose` the names are buttons, which the Tab key goes through, and `choose` is called when one is pressed. A name
 * then also goes where its point would lie under another name or what is over the map, so that each written name can
 * have a point.
 */
export function createLabels(
  layer: HTMLElement,
  surface: Surface,
  overMap: string,
  changed: () => void,
  choose?: (id: string) => void,
) {
  const pen = document.createElement('canvas').getContext('2d')!;
  /** The names of the last frame; a span by name and font, a button by name alone, or it would lose the focus. */
  let written = new Map<string, { id: string; label: HTMLElement; box: Box }>();
  /** The name whose button opened the card, which gives the focus back to it. */
  let opener: string | undefined;
  let widths = new Map<string, number>();
  let size = 0;
  let fonts = { plain: '', chosen: '' };

  const readFont = () => {
    const { fontFamily, fontSize } = getComputedStyle(layer);
    size = parseFloat(fontSize);
    fonts = { plain: `500 ${size}px/${lineHeight} ${fontFamily}`, chosen: `600 ${size * 1.4}px/${lineHeight} ${fontFamily}` };
    widths = new Map();
  };
  readFont();
  const readAgain = () => {
    readFont();
    changed();
  };
  document.fonts.addEventListener('loadingdone', readAgain);
  // A card that slides in is measured on its way.
  document.addEventListener('animationend', changed);
  // Its padding, and so the room inside, follows the size of letters that the visitor chooses in the browser.
  new ResizeObserver(readAgain).observe(layer);

  const widthOf = (text: string, font: string) => {
    const key = font + text;
    let width = widths.get(key);
    if (width === undefined) {
      pen.font = font;
      width = Math.ceil(pen.measureText(text).width);
      widths.set(key, width);
    }
    return width;
  };

  /** Buttons stand in the page from west to east, an order that no movement of the map changes. */
  const createLabel = ({ id, name, x }: Places[number]) => {
    const label = document.createElement(choose ? 'button' : 'span');
    label.textContent = name;
    let next: Element | undefined;
    if (choose) {
      label.dataset.east = `${x}`;
      label.onclick = () => {
        // A screen reader can press a button without giving it the focus, which whatever opens takes over from here.
        label.focus({ preventScroll: true });
        opener = id;
        choose(id);
      };
      next = Array.from(layer.children).find((other) => Number((other as HTMLElement).dataset.east) > x);
    }
    layer.insertBefore(label, next ?? null);
    return label;
  };

  /** What was found over the map so far. */
  const watched = new WeakSet<Element>();
  const covers = new ResizeObserver(changed);

  const covered = () => {
    const { left, top } = layer.getBoundingClientRect();
    return Array.from(document.querySelectorAll(overMap), (element): Box => {
      if (!watched.has(element)) {
        watched.add(element);
        covers.observe(element);
      }
      const box = element.getBoundingClientRect();
      return [box.left - left - gap, box.top - top - gap, box.right - left + gap, box.bottom - top + gap];
    });
  };

  /** Finds room for the names, the first ones first; `kept` gets a box in any case. */
  const arrange = (places: Places, sight: Sight, kept?: Places[number]) => {
    const { width, height, radius, chosenRadius } = sight;
    const most = matchMedia(smallScreen).matches ? 18 : 46;
    const taken = covered();
    const boxes = new Map<Places[number], Box>();

    const isFree = (left: number, top: number, right: number, bottom: number) =>
      left >= gap &&
      right <= width - gap &&
      top >= startTop &&
      bottom <= height - gap &&
      taken.every((box) => left >= box[2] || right <= box[0] || top >= box[3] || bottom <= box[1]);

    const roomFor = (place: Places[number], [x, y]: Point): Box | undefined => {
      const { isChosen, isInFront } = place;
      const long = widthOf(place.name, isChosen ? fonts.chosen : fonts.plain);
      const high = size * lineHeight * (isChosen ? 1.4 : 1);
      const away = (isInFront ? chosenRadius : radius) + gap;
      let top = y - high / 2;
      const fits = (left: number) => isFree(left, top, left + long, top + high);
      let left = [x + away, x - away - long].find(fits);
      if (left === undefined) {
        if (!isChosen) return undefined;
        // The chosen name needs no room of its own: it can also stand above or below its point.
        left = Math.max(gap, Math.min(width - gap - long, x - long / 2));
        const [above, below] = [y - away - high, y + away];
        // Or a little farther off, just past what covers these places.
        const past = taken.flatMap((box) => [box[1] - high, box[3]]);
        const isNear = (top: number) => (top <= above && top > above - 20) || (top >= below && top < below + 20);
        const clear = [above, below, ...past.filter(isNear)].find((top) => isFree(left!, top, left! + long, top + high));
        // The card says the name itself, so a piece of it beside the card would only look broken.
        if (clear === undefined && document.querySelector('.card')) return undefined;
        top = clear ?? (above < startTop ? below : above);
      }
      return [left, top, left + long, top + high];
    };

    // So far apart that each button can be hit: the accessibility rules ask for 24 pixels from line to line.
    const apart = choose ? Math.max(0, 24 - size * lineHeight) : 0;
    for (const place of places) {
      if (boxes.size === most) break;
      const at = !place.isFaded && project(place, sight);
      const isUnder = ([left, top, right, bottom]: Box) =>
        !!at && at[0] > left && at[0] < right && at[1] > top && at[1] < bottom;
      if (choose && place !== kept && taken.some(isUnder)) continue;
      let box = at ? roomFor(place, at) : undefined;
      if (place === kept) box ??= moveInside(written.get(place.id)!.box, width, height);
      else if (!box || !isSeen(place, sight, surface)) continue;

      boxes.set(place, box);
      taken.push([box[0] - gap, box[1] - apart, box[2] + gap, box[3] + apart]);
      if (!at) continue;
      const away = (place.isInFront ? chosenRadius : radius) + gap;
      taken.push([at[0] - away, at[1] - away, at[0] + away, at[1] + away]);
    }
    return boxes;
  };

  const write = (places: Places, sight: Sight): Places => {
    const before = written;
    const hasFocus = (id: string) => before.get(id)?.label === document.activeElement;
    let boxes = arrange(places, sight);
    const focused = places.find(({ id }) => hasFocus(id));
    // Not first from the start, or the names would change as Tab goes through them.
    if (focused && !boxes.has(focused)) {
      boxes = arrange([focused, ...places.filter((place) => place !== focused)], sight, focused);
    }
    if (opener && !hasFocus(opener) && !document.querySelector('.card')) opener = undefined;
    // Without room, the name that opened the card waits, unseen, for the focus to come back.
    const waiting = places.find((place) => place.id === opener && before.has(place.id) && !boxes.has(place));
    if (waiting) boxes.set(waiting, before.get(waiting.id)!.box);

    written = new Map();
    for (const [place, box] of boxes) {
      const font = place.isChosen ? fonts.chosen : fonts.plain;
      const key = choose ? place.id : place.id + font;
      const label = before.get(key)?.label ?? createLabel(place);
      before.delete(key);
      label.style.font = font;
      label.style.opacity = place === waiting ? '0' : '';
      // Without a `tabindex`, Safari treats it like every other button of the page.
      if (place === waiting) label.tabIndex = -1;
      else label.removeAttribute('tabindex');
      // Between two pixels of the screen the letters would be blurred.
      const [x, y] = [box[0], box[1]].map((value) => Math.round(value * devicePixelRatio) / devicePixelRatio);
      label.style.transform = `translate(${x}px, ${y}px)`;
      written.set(key, { id: place.id, label, box });
    }

    const gone = Array.from(before.values(), ({ label }) => label);
    const left = gone.find((label) => label === document.activeElement);
    for (const label of gone) if (label !== left) label.remove();
    if (left) {
      // The next one to the east, or else to the west, takes the focus, but not one that waits unseen for its note.
      const seen = Array.from(layer.children as HTMLCollectionOf<HTMLElement>).filter(
        (label) => label === left || label.style.opacity !== '0',
      );
      const at = seen.indexOf(left);
      const next = seen[at + 1] ?? seen[at - 1] ?? document.querySelector<HTMLElement>('canvas.map')!;
      next.focus({ preventScroll: true });
      left.remove();
    }
    return Array.from(boxes.keys()).filter((place) => place !== waiting);
  };

  return {
    /** Runs with every frame, and returns the places whose names can be seen now. */
    write,
    /** The id of the name that is written at a place on the canvas. */
    idAt: ([x, y]: Point) =>
      [...written.values()].find(
        ({ label, box }) => label.style.opacity !== '0' && x >= box[0] && y >= box[1] && x <= box[2] && y <= box[3],
      )?.id,
  };
}
