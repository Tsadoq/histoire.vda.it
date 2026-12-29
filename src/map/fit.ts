import { farthestForAll, type Camera, type Goal } from './camera';
import { project, type Spot } from './points';
import { matrixOf, type Lens, type View } from './view';

/** A part of the canvas, in CSS pixels from its upper left corner. */
export interface Part {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface Setting {
  camera: Pick<Camera, 'viewOf'>;
  lens: Lens;
  size: { width: number; height: number };
}

/** Pixels between a place and the edge of the part, for its point. */
const room = 24;
/** So much of the valley shows at least, in map units, also around places that are close together. */
const narrowest = 90;

const middleOf = (values: number[]) => (Math.min(...values) + Math.max(...values)) / 2;
const isInside = (at: number, from: number, to: number) => at >= from + room && at <= to - room;

/**
 * Finds the closest view from a side, the south unless told, that has all the places in a part of the canvas, or else
 * the farthest one.
 */
export function fitPlaces(
  places: readonly Spot[],
  part: Part,
  { camera, lens, size }: Setting,
  side: Pick<View, 'azimuth' | 'pitch'> = { azimuth: 0, pitch: 0.82 },
): Goal {
  const middle = { x: middleOf(places.map(({ x }) => x)), y: middleOf(places.map(({ y }) => y)), ...side };

  /** Where the places are on the screen, also outside the canvas, and nothing for one behind the camera. */
  const look = (goal: Goal) => {
    // The camera has limits, and mountains lift it.
    const view = camera.viewOf(goal, farthestForAll);
    const picture = { matrix: matrixOf(view, lens, size.width, size.height), ...size, radius: Infinity };
    return { distance: view.distance, spots: places.map((place) => project(place, picture) ?? ([NaN, NaN] as const)) };
  };

  const first = (narrowest * lens.focal) / Math.max(1, part.right - part.left);
  for (let distance = Math.max(1, first); ; distance *= 1.03) {
    const { spots } = look({ ...middle, distance, right: 0, down: 0 });
    // High ground stands far above the place looked at, so what shows comes to the middle and not that place.
    const goal = {
      ...middle,
      distance,
      right: middleOf([part.left, part.right]) - middleOf(spots.map(([across]) => across)) || 0,
      down: middleOf([part.top, part.bottom]) - middleOf(spots.map(([, down]) => down)) || 0,
    };
    const seen = look(goal);
    const isInPart = ([across, down]: readonly [number, number]) =>
      isInside(across, part.left, part.right) && isInside(down, part.top, part.bottom);
    if (seen.spots.every(isInPart) || seen.distance < distance) return goal;
  }
}
