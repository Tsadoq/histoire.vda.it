// Joins the flight to the page. Only the way from the home page loads this file.
import { currentFrame, onFrame } from '../hours/frame';
import type { Arrival } from './arrival';
import { fly } from './fly';

/** Waits until the page has drawn its view. */
const firstFrame = () =>
  new Promise<void>((resolve) => {
    if (currentFrame()) return resolve();
    const stop = onFrame(() => {
      stop();
      // The preparation of the flight is a block of its own, or a tap would have to wait for both.
      setTimeout(resolve);
    });
  });

export async function join(arrival: Arrival) {
  const [files] = await Promise.all([arrival.files, firstFrame()]);
  const canvas = document.querySelector<HTMLCanvasElement>('canvas.flight')!;
  const start = document.querySelector<HTMLImageElement>('#start img')!;
  fly(canvas, start, () => currentFrame()!, arrival, files);
}
