import file from './stars.json?url&no-inline';
import { inSky, within } from './sun';
import type { Place } from './types';

/** Right ascension, declination and magnitude of one star after the other; none until the file is there. */
let stars: number[] = [];
let isAsked = false;

function load(redraw: () => void) {
  isAsked = true;
  fetch(file)
    .then((response) => response.json())
    .then(
      (read: number[]) => {
        stars = read;
        redraw();
      },
      // Without the file the night has no stars, and the rest of the page goes on. A later drawing asks again, but not at
      // once: the view draws often.
      () => setTimeout(() => (isAsked = false), 10_000),
    );
}

/** Draws the stars of a moment with a strength from 0 to 1. `redraw` draws the present state, once their file is there. */
export function drawStars(
  context: CanvasRenderingContext2D,
  moment: number,
  place: Place,
  toX: (bearing: number) => number,
  toY: (angle: number) => number,
  strength: number,
  redraw: () => void,
): void {
  if (!isAsked) load(redraw);

  context.save();
  context.fillStyle = '#fff';
  for (let at = 0; at < stars.length; at += 3) {
    const { bearing, angle } = inSky(moment, place, stars[at]!, stars[at + 1]!);
    if (angle < 0) continue;
    // A smaller magnitude is a brighter star.
    const magnitude = stars[at + 2]!;
    context.globalAlpha = strength * within(1.1 - 0.16 * magnitude, 0.25, 1);
    context.beginPath();
    context.arc(toX(bearing), toY(angle), within(2.3 - 0.36 * magnitude, 0.65, 2.8), 0, 2 * Math.PI);
    context.fill();
  }
  context.restore();
}
