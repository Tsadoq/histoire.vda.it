import type { Heights } from './heights';
import { metre } from './view';

/** Size of the map in map units, to the east and to the south. */
export const mapSize = { width: 1000, height: 646.505 };
/** Where the side walls end, below every height. */
const foot = -4;

/** Corners as x, y, z in map units, with y up. */
export interface Ground {
  corners: Float32Array;
  /** Three corners for each triangle. */
  triangles: Uint32Array;
  /** The side walls from the edge of the region down, three corners for each triangle, without an index. */
  walls: Float32Array;
}

/** Builds the ground from every cell, or from every `step`-th one in both directions. */
export function buildGround({ columns, rows, metres }: Heights, step: number): Ground {
  const width = Math.floor((columns - 1) / step) + 1;
  const height = Math.floor((rows - 1) / step) + 1;

  const cornerOf = new Int32Array(width * height).fill(-1);
  const corners: number[] = [];
  for (let cell = 0; cell < cornerOf.length; cell++) {
    const column = (cell % width) * step;
    const row = Math.floor(cell / width) * step;
    const metresHere = metres[row * columns + column]!;
    if (!metresHere) continue;
    cornerOf[cell] = corners.length / 3;
    corners.push((column / (columns - 1)) * mapSize.width, metresHere * metre, (row / (rows - 1)) * mapSize.height);
  }

  // A side between two triangles is walked twice, which leaves 0; at the edge 1 stays.
  // From its first cell a side leads to the next cell, or to one of three in the row below.
  const ends = [1, width - 1, width, width + 1];
  const walked = new Uint8Array(cornerOf.length * ends.length);
  const walk = (from: number, to: number) => {
    walked[Math.min(from, to) * ends.length + ends.indexOf(Math.abs(to - from))]! ^= 1;
  };

  const triangles: number[] = [];
  const addTriangle = (a: number, b: number, c: number) => {
    if (cornerOf[a]! < 0 || cornerOf[b]! < 0 || cornerOf[c]! < 0) return;
    triangles.push(cornerOf[a]!, cornerOf[b]!, cornerOf[c]!);
    walk(a, b);
    walk(b, c);
    walk(c, a);
  };
  for (let row = 0; row < height - 1; row++) {
    for (let column = 0; column < width - 1; column++) {
      const northWest = row * width + column;
      const northEast = northWest + 1;
      const southWest = northWest + width;
      const southEast = southWest + 1;
      if (cornerOf[northWest]! >= 0 && cornerOf[southEast]! >= 0) {
        addTriangle(northWest, southWest, southEast);
        addTriangle(northWest, southEast, northEast);
      } else {
        addTriangle(northWest, southWest, northEast);
        addTriangle(northEast, southWest, southEast);
      }
    }
  }

  const walls: number[] = [];
  walked.forEach((atEdge, side) => {
    if (!atEdge) return;
    const first = Math.floor(side / ends.length);
    const [a, b] = [first, first + ends[side % ends.length]!].map((cell) => {
      const at = cornerOf[cell]! * 3;
      return [corners[at]!, corners[at + 1]!, corners[at + 2]!] as const;
    }) as [readonly [number, number, number], readonly [number, number, number]];
    const [belowA, belowB] = [[a[0], foot, a[2]] as const, [b[0], foot, b[2]] as const];
    walls.push(...a, ...belowA, ...b, ...b, ...belowA, ...belowB);
  });

  return {
    corners: new Float32Array(corners),
    triangles: new Uint32Array(triangles),
    walls: new Float32Array(walls),
  };
}
