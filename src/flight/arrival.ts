import type { Frame } from '../hours/frame';

/** Why the way from the home page is over. */
export type End = 'landed' | 'tapped' | 'late' | 'resized' | 'lost' | 'failed';

/** The way from the home page to the hours. */
export interface Arrival {
  /** The valley has grown and the page is on the screen. */
  shown: Promise<void>;
  isOver: boolean;
  onEnd(listener: () => void): void;
  /** The flight starts, with its first picture on the screen: `late` ends nothing any more. */
  begin(): void;
  /** Only the first call counts. */
  end(how: End): void;
}

/** What the flight loads. */
export interface FlightFiles {
  ground: ArrayBuffer;
  light: ImageBitmap;
}

/** Flies from the start picture down to the view that `frame` gives. */
export type Fly = (
  canvas: HTMLCanvasElement,
  start: HTMLImageElement,
  frame: () => Frame,
  arrival: Arrival,
  files: FlightFiles,
) => void;
