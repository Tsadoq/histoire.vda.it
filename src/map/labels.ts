import type { Point } from './camera';
import { isSeen, project, type Places, type Sight } from './points';
import type { Surface } from './surface';
import { smallScreen, startTop } from './view';

type Box = readonly [left: number, top: number, right: number, bottom: number];

/** Pixels that stay free around a name. */
const gap = 4;
const lineHeight = 1.3;

/**
 * Writes names beside their points into `layer`, which covers the canvas and gives the font. `changed` is called when
 * the names need another look.
 */
export function createLabels(layer: HTMLElement, surface: Surface, changed: () => void) {
  const pen = document.createElement('canvas').getContext('2d')!;
  /** The names of the last frame, by name and font. */
  let written = new Map<string, { id: string; label: HTMLElement; box: Box }>();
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

  const createLabel = (text: string, font: string) => {
    const label = document.createElement('span');
    label.textContent = text;
    label.style.font = font;
    layer.append(label);
    return label;
  };

  /** What was found over the map so far. */
  const watched = new WeakSet<Element>();
  const covers = new ResizeObserver(changed);

  /** What lies over the map, such as buttons, panels and the credit, where a name would be cut. */
  const covered = () => {
    const { left, top } = layer.getBoundingClientRect();
    // The row of the filter as a whole, because its buttons move sideways; the panel of the search also while it is closed.
    return Array.from(document.querySelectorAll('.glass, .map-credit, .filter-row, .search-panel'), (element): Box => {
      if (!watched.has(element)) {
        watched.add(element);
        covers.observe(element);
      }
      const box = element.getBoundingClientRect();
      return [box.left - left - gap, box.top - top - gap, box.right - left + gap, box.bottom - top + gap];
    });
  };

  const write = (places: Places, sight: Sight) => {
    const { width, height, radius, chosenRadius } = sight;
    const most = matchMedia(smallScreen).matches ? 18 : 46;
    const taken = covered();
    const before = written;
    written = new Map();

    const isFree = (left: number, top: number, right: number, bottom: number) =>
      left >= gap &&
      right <= width - gap &&
      top >= startTop &&
      bottom <= height - gap &&
      taken.every((box) => left >= box[2] || right <= box[0] || top >= box[3] || bottom <= box[1]);

    for (const place of places) {
      if (written.size === most) break;
      const at = !place.isFaded && project(place, sight);
      if (!at) continue;

      const { isChosen, isInFront } = place;
      const font = isChosen ? fonts.chosen : fonts.plain;
      const long = widthOf(place.name, font);
      const high = size * lineHeight * (isChosen ? 1.4 : 1);
      const away = (isInFront ? chosenRadius : radius) + gap;
      let top = at[1] - high / 2;
      const fits = (left: number) => isFree(left, top, left + long, top + high);
      let left = [at[0] + away, at[0] - away - long].find(fits);
      if (left === undefined) {
        if (!isChosen) continue;
        // The chosen name needs no room of its own: it can also stand above or below its point.
        left = Math.max(gap, Math.min(width - gap - long, at[0] - long / 2));
        const [above, below] = [at[1] - away - high, at[1] + away];
        // Or a little farther off, just past what covers these places.
        const past = taken.flatMap((box) => [box[1] - high, box[3]]);
        const isNear = (top: number) => (top <= above && top > above - 20) || (top >= below && top < below + 20);
        const clear = [above, below, ...past.filter(isNear)].find((top) => isFree(left!, top, left! + long, top + high));
        // The card says the name itself, so a piece of it beside the card would only look broken.
        if (clear === undefined && document.querySelector('.card')) continue;
        top = clear ?? (above < startTop ? below : above);
      }
      if (!isSeen(place, sight, surface)) continue;

      const key = place.id + font;
      const label = before.get(key)?.label ?? createLabel(place.name, font);
      before.delete(key);
      // Between two pixels of the screen the letters would be blurred.
      const [x, y] = [left, top].map((value) => Math.round(value * devicePixelRatio) / devicePixelRatio);
      label.style.transform = `translate(${x}px, ${y}px)`;
      written.set(key, { id: place.id, label, box: [left, top, left + long, top + high] });
      taken.push(
        [left - gap, top, left + long + gap, top + high],
        [at[0] - away, at[1] - away, at[0] + away, at[1] + away],
      );
    }
    for (const { label } of before.values()) label.remove();
  };

  return {
    /** Runs with every frame. */
    write,
    /** The id of the name that is written at a place on the canvas. */
    idAt: ([x, y]: Point) =>
      [...written.values()].find(({ box }) => x >= box[0] && y >= box[1] && x <= box[2] && y <= box[3])?.id,
  };
}
