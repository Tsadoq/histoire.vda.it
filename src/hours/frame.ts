/** Whether the page is laid out for a phone: the same question as in the style sheets, whose width counts a scroll bar. */
export const isPhone = () => matchMedia('(max-width: 760px)').matches;

/** The size of letters that the visitor has set: 1rem in pixels. */
export const letterSize = () => parseFloat(getComputedStyle(document.documentElement).fontSize);

/** What is on the screen now, in CSS pixels from the upper left corner of the view. */
export interface Frame {
  pixelsPerDegree: number;
  /** The bearing in the middle. */
  centre: number;
  /** How far down the horizon lies. */
  horizon: number;
  width: number;
  height: number;
  picture: HTMLImageElement;
  /** The angle of the upper edge of the picture. */
  top: number;
  /** For each hour peak its column and the upper edge of its name; none while it is out of sight. */
  names: ({ x: number; top: number } | undefined)[];
}

const listeners = new Set<(frame: Frame) => void>();
let current: Frame | undefined;

/** The view calls it after each drawing. */
export function setFrame(frame: Frame) {
  current = frame;
  listeners.forEach((listener) => listener(frame));
}

export const currentFrame = () => current;

/** Returns a function that ends it. */
export function onFrame(listener: (frame: Frame) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
