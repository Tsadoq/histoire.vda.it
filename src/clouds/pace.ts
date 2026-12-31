/** What is drawn, from the best look to the least work. */
const steps = [
  { layers: 6, density: 2 },
  { layers: 4, density: 2 },
  { layers: 4, density: 1.5 },
  { layers: 1, density: 1.5 },
] as const;

/**
 * So many frames are looked at together, drawn or at rest. One long pause among them does not change their median.
 * After a rest the first drawn frames come fast on any device, because the browser lets some wait; they do not count.
 */
const drawn = 30;
const rested = 10;
const uncounted = 10;
/** More milliseconds from frame to frame are too slow: 60 frames a second take 17 each, 30 take 33. */
const slow = 24;

/**
 * Finds out from the times of the frames whether drawing is too slow. A slow frame alone does not say why it is slow:
 * a phone that saves power also gives only 30 a second. So the picture then rests for some frames. Only when frames come
 * faster without drawing, and slowly again with it, less is drawn from then on. It never goes back to more.
 *
 * To be called for each frame in which moving clouds are due. `mayRest` is false when the frame has to be drawn.
 */
export function createPace() {
  let step = 0;
  let last = 0;
  let restAfter = 0;
  /** Twice as long after each rest that changed nothing: the page may only have been busy, or it always is this slow. */
  let wait = 1000;
  let times: number[] = [];
  /** The medians while drawing, while resting and while drawing again, as far as they are known. */
  let medians: number[] = [];

  return (now: number, mayRest: boolean) => {
    times.push(now - last);
    last = now;
    // A rest that is broken off says nothing.
    if (medians.length === 1 && !mayRest) [times, medians] = [[], []];
    if (times.length === (medians.length === 1 ? rested : uncounted + drawn)) {
      const counted = times.slice(-drawn).sort((a, b) => a - b);
      medians.push(counted[counted.length / 2]!);
      times = [];
      const [drawing, resting = 0, again = drawing] = medians as [number, number?, number?];
      const quicker = Math.min(drawing, again);
      if (quicker <= slow || now < restAfter || step === steps.length - 1) medians = [];
      else if (resting > 0.75 * quicker) {
        medians = [];
        restAfter = now + wait;
        wait *= 2;
      } else if (medians.length === 3) {
        medians = [];
        step++;
      }
    }
    return { ...steps[step]!, isResting: medians.length === 1 && mayRest };
  };
}
