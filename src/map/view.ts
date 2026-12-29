/** Metres to map units, of 88.352 m each, with the heights raised by a factor of 1.6. */
export const metre = 1.6 / 88.352;

/** The nearest that the picture shows, as a share of the distance to the place looked at. */
export const nearShare = 0.08;

/** The screens that get the coarser ground, the view from farther above and the still picture for them. */
export const smallScreen = '(max-width: 860px)';

/** Where the camera stands: what it looks at, in map units, and from where, in map units and radians. */
export interface View {
  x: number;
  y: number;
  /** Of the point it looks at. */
  height: number;
  distance: number;
  azimuth: number;
  pitch: number;
  /** How far right of and below the lens's point the place looked at stands, in CSS pixels. */
  right: number;
  down: number;
}

/** The focal length, and where the point looked at stands in a view without a shift, in CSS pixels. */
export interface Lens {
  focal: number;
  x: number;
  y: number;
}

interface Start {
  view: View;
  /** The picture that shows the whole valley in this view. */
  picture: { width: number; height: number; lens: Lens };
}

const middle = { x: 500, y: 335, height: 16.5, azimuth: 0, right: 0, down: 0 };

export const starts: Record<'wide' | 'small', Start> = {
  wide: {
    view: { ...middle, distance: 1337, pitch: 0.92 },
    picture: { width: 1340, height: 800, lens: { focal: 1680, x: 650, y: 400 } },
  },
  small: {
    view: { ...middle, distance: 4119, pitch: 1.05 },
    picture: { width: 800, height: 476, lens: { focal: 3150, x: 396, y: 244 } },
  },
};

/** The header floats over this part of the map, in CSS pixels, so the valley starts below it. */
export const startTop = 72;

/** Lays the start picture into the space below `startTop`, as `object-fit: contain` does. */
export function startLens({ width, height, lens }: Start['picture'], mapWidth: number, mapHeight: number): Lens {
  const space = mapHeight - startTop;
  const scale = Math.max(0, Math.min(mapWidth / width, space / height));
  return {
    focal: lens.focal * scale,
    x: mapWidth / 2 + (lens.x - width / 2) * scale,
    y: startTop + space / 2 + (lens.y - height / 2) * scale,
  };
}

/** From map units, with x to the east, y up and z to the south, to the canvas; column by column, as WebGL reads it. */
export function matrixOf(view: View, lens: Lens, mapWidth: number, mapHeight: number): Float32Array {
  const { x, y, height, distance, azimuth, pitch } = view;
  const [sinA, cosA, sinP, cosP] = [Math.sin(azimuth), Math.cos(azimuth), Math.sin(pitch), Math.cos(pitch)];
  const right = [cosA, 0, -sinA];
  const up = [-sinA * sinP, cosP, -cosA * sinP];
  const back = [sinA * cosP, sinP, cosA * cosP];
  const from = (axis: number[]) => axis[0]! * x + axis[1]! * height + axis[2]! * y;
  const [toRight, toUp, toBack] = [-from(right), -from(up), -from(back) - distance];

  const near = Math.max(2, distance * nearShare);
  const far = distance + 1600;
  const across = (2 * lens.focal) / mapWidth;
  const upward = (2 * lens.focal) / mapHeight;
  const shiftX = (2 * (lens.x + view.right)) / mapWidth - 1;
  const shiftY = 1 - (2 * (lens.y + view.down)) / mapHeight;
  const depth = (far + near) / (near - far);

  const column = (r: number, u: number, b: number) => [across * r - shiftX * b, upward * u - shiftY * b, depth * b, -b];
  const last = column(toRight, toUp, toBack);
  last[2]! += (2 * far * near) / (near - far);
  return new Float32Array([0, 1, 2].flatMap((axis) => column(right[axis]!, up[axis]!, back[axis]!)).concat(last));
}
