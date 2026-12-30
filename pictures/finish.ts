/**
 * Writes src/flight/ground.bin from the points that encode.py packed: these, then one bit for each
 * triangle between them, the lowest first, that says whether it lies inside the region. The page
 * builds the same triangles again from the points.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import Delaunator from 'delaunator';

const work = new URL('work/', import.meta.url);
const flight = new URL('../src/flight/', import.meta.url);
/** Column and row of one point after the other. */
const corners = new Float64Array(new Uint8Array(readFileSync(new URL('corners.raw', work))).buffer);
/** One byte for each cell of the terrain, row after row: whether it lies inside the region. */
const inside = readFileSync(new URL('inside.raw', work));
const [columns] = JSON.parse(readFileSync(new URL('meta.json', flight), 'utf8')).grid;

const { triangles } = new Delaunator(corners);
const bits = Buffer.alloc(Math.ceil(triangles.length / 24));
for (let i = 0; i < triangles.length / 3; i++) {
  const [a, b, c] = triangles.subarray(3 * i, 3 * i + 3);
  /** The column (0) or row (1) of the middle of the triangle. */
  const middle = (axis: number) => Math.round((corners[2 * a + axis] + corners[2 * b + axis] + corners[2 * c + axis]) / 3);
  if (inside[middle(1) * columns + middle(0)]) bits[i >> 3] |= 1 << (i & 7);
}
const points = readFileSync(new URL('points.raw', work));
writeFileSync(new URL('ground.bin', flight), gzipSync(Buffer.concat([points, bits]), { level: 9 }));
