import { mapSize, type Ground } from './ground';
import type { Heights } from './heights';
import { metre } from './view';

/** Side of the squares, in cells, whose mean height the camera goes by: about 1.5 km. */
const square = 12;

/** In map units. */
export interface Place {
  x: number;
  y: number;
}

/** Answers where the ground is and how high, in map units. */
export interface Surface {
  /** 0 outside the region, beyond the cells at its edge. */
  height(x: number, y: number): number;
  /** Of the whole ground. */
  highest: number;
  /** The height of the wider area, so that the camera does not follow every ridge. */
  broadHeight(x: number, y: number): number;
  /** The place itself, or the closest one on the edge of the region when it lies outside. */
  closestInside(x: number, y: number): [x: number, y: number];
}

/** The ground on which a place stands: its own, or where it has none that of the closest edge of the region. */
export function groundOf(surface: Surface, { x, y }: Place) {
  const at: readonly [x: number, y: number] = surface.height(x, y) ? [x, y] : surface.closestInside(x, y);
  return { at, height: surface.height(...at) };
}

export function createSurface({ columns, rows, metres }: Heights, walls: Ground['walls']): Surface {
  const wide = Math.ceil(columns / square);
  const sums = new Float64Array(wide * Math.ceil(rows / square));
  const counts = new Uint32Array(sums.length);
  metres.forEach((height, cell) => {
    if (!height) return;
    const at = Math.floor(Math.floor(cell / columns) / square) * wide + Math.floor((cell % columns) / square);
    sums[at]! += height * metre;
    counts[at]!++;
  });

  /** Reads a grid between its cells; what lies beyond it counts as 0. */
  const between = (grid: ArrayLike<number>, width: number, column: number, row: number) => {
    const [left, top] = [Math.floor(column), Math.floor(row)];
    const [u, v] = [column - left, row - top];
    const at = (c: number, r: number) => (c < 0 || c >= width ? 0 : (grid[r * width + c] ?? 0));
    return (
      (at(left, top) * (1 - u) + at(left + 1, top) * u) * (1 - v) +
      (at(left, top + 1) * (1 - u) + at(left + 1, top + 1) * u) * v
    );
  };
  const columnOf = (x: number) => (x / mapSize.width) * (columns - 1);
  const rowOf = (y: number) => (y / mapSize.height) * (rows - 1);
  const isInside = (x: number, y: number) => {
    const [column, row] = [Math.round(columnOf(x)), Math.round(rowOf(y))];
    return column >= 0 && column < columns && !!metres[row * columns + column];
  };

  const inside = Uint8Array.from(metres, (height) => (height ? 1 : 0));

  return {
    highest: metres.reduce((highest, height) => Math.max(highest, height)) * metre,

    height(x, y) {
      const [column, row] = [columnOf(x), rowOf(y)];
      // Many summits stand on the border, where cells outside, which have no height, must not pull them down.
      return (between(metres, columns, column, row) / (between(inside, columns, column, row) || 1)) * metre;
    },

    broadHeight(x, y) {
      const [column, row] = [(columnOf(x) + 0.5) / square - 0.5, (rowOf(y) + 0.5) / square - 0.5];
      return between(sums, wide, column, row) / (between(counts, wide, column, row) || 1);
    },

    closestInside(x, y) {
      if (isInside(x, y)) return [x, y];
      let closest: [number, number] = [x, y];
      let shortest = Infinity;
      // Each wall is two triangles, whose first and third corner are the ends of a piece of the edge.
      for (let at = 0; at < walls.length; at += 18) {
        const [fromX, fromY] = [walls[at]!, walls[at + 2]!];
        const [alongX, alongY] = [walls[at + 6]! - fromX, walls[at + 8]! - fromY];
        const share = ((x - fromX) * alongX + (y - fromY) * alongY) / (alongX ** 2 + alongY ** 2);
        const part = Math.max(0, Math.min(1, share));
        const [edgeX, edgeY] = [fromX + part * alongX, fromY + part * alongY];
        const way = Math.hypot(edgeX - x, edgeY - y);
        if (way < shortest) {
          shortest = way;
          closest = [edgeX, edgeY];
        }
      }
      return closest;
    },
  };
}
