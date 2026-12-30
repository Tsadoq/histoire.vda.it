// The ground as the scripts in `pictures/` pack it: points that lie close where the skyline needs them, without their triangles.
import Delaunator from 'delaunator';
import meta from './meta.json';
import { eye, picture } from './path';

/** Metres between two points of the terrain. */
const cell = 16;
const [columns, rows] = meta.grid as [number, number];
/** Metres above the sea; where the walls of the start picture end. */
const foot = picture.lowest - picture.wall / picture.metre;

/** Triangles that lie together, with a ball around them, in metres from the eye. */
interface Part {
  first: number;
  count: number;
  east: number;
  south: number;
  radius: number;
}

export interface Ground {
  /** For each corner the metres east, up and south of the eye, and its depth on a wall from 0 to 1, or -1. */
  corners: Float32Array;
  triangles: Uint32Array;
  /** The nearest first. */
  parts: Part[];
  walls: { first: number; count: number };
}

export function buildGround(packed: ArrayBuffer): Ground {
  const bytes = new Uint8Array(packed);
  const count = new DataView(packed).getUint32(0, true);
  /** Steps from one point to the next, low bytes first, then high bytes. */
  const readColumn = (place: number) => {
    const column = new Int32Array(count);
    const at = 4 + 2 * place * count;
    for (let i = 0, value = 0; i < count; i++) {
      const step = bytes[at + i]! | (bytes[at + count + i]! << 8);
      value += step & 1 ? -(step + 1) / 2 : step / 2;
      column[i] = value;
    }
    return column;
  };
  const [x, y, metres] = [readColumn(0), readColumn(1), readColumn(2)];
  const insideBits = bytes.subarray(4 + 6 * count);

  const flat = new Float64Array(2 * count);
  for (let i = 0; i < count; i++) {
    flat[2 * i] = x[i]!;
    flat[2 * i + 1] = y[i]!;
  }
  const { triangles: all, halfedges } = new Delaunator(flat);
  const isInside = (triangle: number) => ((insideBits[triangle >> 3]! >> (triangle & 7)) & 1) === 1;

  const edges: number[] = [];
  for (let side = 0; side < all.length; side++) {
    const across = halfedges[side]!;
    if (!isInside(Math.floor(side / 3)) || (across >= 0 && isInside(Math.floor(across / 3)))) continue;
    edges.push(all[side]!, all[side % 3 === 2 ? side - 2 : side + 1]!);
  }

  const corners = new Float32Array(4 * (count + 2 * edges.length));
  const put = (corner: number, point: number, height: number, depth: number) =>
    corners.set([x[point]! * cell - eye.east, height - eye.metres, y[point]! * cell - eye.south, depth], 4 * corner);
  for (let i = 0; i < count; i++) put(i, i, metres[i]!, -1);

  // In squares of 256 points a side, so that what is out of sight costs nothing.
  const side = 256;
  const across = Math.ceil(columns / side);
  const squares = Array.from({ length: across * Math.ceil(rows / side) }, (): number[] => []);
  for (let triangle = 0; triangle < all.length / 3; triangle++) {
    if (!isInside(triangle)) continue;
    const three = [all[3 * triangle]!, all[3 * triangle + 1]!, all[3 * triangle + 2]!] as const;
    const middle = (column: Int32Array) => Math.floor((column[three[0]]! + column[three[1]]! + column[three[2]]!) / 3 / side);
    squares[middle(y) * across + middle(x)]!.push(...three);
  }

  const triangles = new Uint32Array(all.length + 3 * edges.length);
  const parts: Part[] = [];
  let at = 0;
  for (const square of squares) {
    if (!square.length) continue;
    let [west, east, north, south] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const corner of square) {
      west = Math.min(west, corners[4 * corner]!);
      east = Math.max(east, corners[4 * corner]!);
      north = Math.min(north, corners[4 * corner + 2]!);
      south = Math.max(south, corners[4 * corner + 2]!);
    }
    triangles.set(square, at);
    parts.push({
      first: at,
      count: square.length,
      east: (west + east) / 2,
      south: (north + south) / 2,
      // With room for the heights, which move a point on the slanted picture.
      radius: Math.hypot(east - west, south - north, 6000) / 2,
    });
    at += square.length;
  }
  parts.sort((a, b) => Math.hypot(a.east, a.south) - Math.hypot(b.east, b.south));

  const walls = { first: at, count: 3 * edges.length };
  for (let i = 0; i < edges.length; i += 2) {
    const [a, b, corner] = [edges[i]!, edges[i + 1]!, count + 2 * i];
    put(corner, a, metres[a]!, 0);
    put(corner + 1, b, metres[b]!, 0);
    put(corner + 2, a, foot, 1);
    put(corner + 3, b, foot, 1);
    triangles.set([corner, corner + 1, corner + 2, corner + 1, corner + 3, corner + 2], at);
    at += 6;
  }
  return { corners, triangles: triangles.subarray(0, at), parts, walls };
}
