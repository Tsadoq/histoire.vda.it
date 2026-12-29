import { farthestForAll, type Camera, type Goal } from './camera';
import { project, type Spot } from './points';
import { matrixOf, type Lens } from './view';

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
const pitch = 0.82;

const isInside = (at: number, from: number, to: number) => at >= from + room && at <= to - room;

/** Finds the closest view from the south that has all the places in a part of the canvas, or else the farthest one. */
export function fitPlaces(places: readonly Spot[], part: Part, { camera, lens, size }: Setting): Goal {
  const middleOf = (values: number[]) => (Math.min(...values) + Math.max(...values)) / 2;
  const goal = {
    x: middleOf(places.map(({ x }) => x)),
    y: middleOf(places.map(({ y }) => y)),
    azimuth: 0,
    pitch,
    right: middleOf([part.left, part.right]) - lens.x,
    down: middleOf([part.top, part.bottom]) - lens.y,
  };

  const first = (narrowest * lens.focal) / Math.max(1, part.right - part.left);
  for (let distance = Math.max(1, first); ; distance *= 1.03) {
    // The camera has limits, and mountains lift it.
    const view = camera.viewOf({ ...goal, distance }, farthestForAll);
    const picture = { matrix: matrixOf(view, lens, size.width, size.height), ...size, radius: 0 };
    const isInPart = (place: Spot) => {
      const at = project(place, picture);
      return at && isInside(at[0], part.left, part.right) && isInside(at[1], part.top, part.bottom);
    };
    if (places.every(isInPart) || view.distance < distance) return { ...goal, distance };
  }
}
