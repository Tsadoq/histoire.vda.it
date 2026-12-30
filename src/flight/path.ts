// Where the camera is at each moment, from the picture of the home page down to the eye in piazza Chanoux.
import type { Frame } from '../hours/frame';
import meta from './meta.json';

const radian = Math.PI / 180;
/** The eye, three metres above the ground: metres to the east, to the south and above the sea. */
export const eye = { east: meta.e[0]!, south: meta.e[1]!, metres: meta.z0 };
/** From the north of the terrain to the true north there, in degrees. */
export const northTurn = meta.conv;

/** How `pictures/valley.py` lays out its pictures: the part of the uncropped picture that they show, and its measures. */
const [left, above, width, height] = meta.box as [number, number, number, number];
export const picture = { left, above, width, height, cell: meta.cell, top: 250, row: 0.8, metre: 0.046, lowest: 280, wall: 72 };

/** Where the start picture lies on the screen, in CSS pixels. */
interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (a: number, b: number, value: number) => {
  const t = Math.max(0, Math.min(1, (value - a) / (b - a)));
  return t * t * t * (t * (6 * t - 15) + 10);
};

/** Leaves gently, keeps an even pace and comes to rest. */
function pace(time: number) {
  const [begin, end] = [0.34, 0.42];
  const speed = 1 / (1 - begin / 2 - end / 2);
  const ramp = (t: number) => t ** 3 - t ** 4 / 2;
  if (time < begin) return speed * begin * ramp(time / begin);
  if (time > 1 - end) return 1 - speed * end * ramp((1 - time) / end);
  return speed * (time - begin / 2);
}

/** Metres; from so far away nothing of the perspective is left, and the zoom ends as if from `close`. */
const [farAway, close] = [4e7, 900];
/** The slanted picture has no perspective: 0.8 px down for each row, 0.046 px up for each metre. */
const slant = { pitch: Math.asin(picture.row), rise: (picture.metre * picture.cell) / 0.6 };

export type Moment = ReturnType<ReturnType<typeof flightPath>>;

/** The camera at a time between 0 and 1, on its way from the start picture to the view of the page. */
export function flightPath(from: Box, land: Pick<Frame, 'pixelsPerDegree' | 'horizon' | 'centre'>, screenWidth: number) {
  const pixel = from.width / picture.width;
  const start = {
    x: from.x + (eye.east / picture.cell - picture.left) * pixel,
    y:
      from.y +
      (picture.top +
        (eye.south / picture.cell) * picture.row -
        (eye.metres - picture.lowest) * picture.metre -
        picture.above) *
        pixel,
    scale: pixel / picture.cell,
  };
  const lastFocal = land.pixelsPerDegree / radian;
  const [first, last] = [Math.log(start.scale), Math.log(lastFocal / close)];

  return (time: number) => {
    // The lens goes from a very long one to that of the skyline while the camera comes nearer.
    const focal = 1 / mix(1 / (start.scale * farAway), 1 / lastFocal, smooth(-0.02, 0.6, time));
    const zoom = pace(time);
    const distance = Math.max(0, focal / Math.exp(mix(first, last, zoom)) - close * smooth(0.6, 1, zoom));
    // Flatter as it comes down, but over the slopes north of the town.
    const low = 25 * radian * (distance / (distance + 260)) ** 0.8;
    const shift = smooth(0.02, 0.75, time);
    const nearing = smooth(0.5, 0.97, time);
    const [x, y] = [mix(start.x, screenWidth / 2, shift), mix(start.y, land.horizon, shift)];
    const grown = Math.exp((last - first) * zoom);
    return {
      focal,
      distance,
      pitch: mix(slant.pitch, low, smooth(0.15, 0.85, time)),
      heading: (land.centre - northTurn) * radian * smooth(0.14, 0.86, time),
      rise: mix(slant.rise, 1, smooth(0.14, 0.7, time)),
      x,
      y,
      /** Where the start picture lies by now. */
      box: {
        x: x + (from.x - start.x) * grown,
        y: y + (from.y - start.y) * grown,
        width: from.width * grown,
        height: from.height * grown,
      },
      // Shares from 0 to 1. Of the earth's curve:
      curve: smooth(0.3, 0.7, time),
      // of a projection that measures the same in every degree, as the skyline picture does:
      round: smooth(0.6, 0.94, time),
      // of the haze, and of the page's own sky behind the ground:
      haze: smooth(0.35, 0.75, time),
      // of the skyline picture on the ground:
      painted: smooth(0.58, 0.92, time),
      // of the start picture on the ground, of the whole of it behind the ground, and of its shadow:
      start: 1 - smooth(0.02, 0.3, time),
      behind: 1 - smooth(0, 0.05, time),
      shadow: 1 - smooth(0.02, 0.2, time),
      /** The ground fades between these degrees below the horizon, by so much. */
      fade: [smooth(0.5, 0.72, time), mix(26, 1, nearing), mix(62, 7, nearing)] as const,
      /** The skyline picture also covers what lies around the eye. */
      everywhere: smooth(0.93, 1, time),
      centre: land.centre,
    };
  };
}
