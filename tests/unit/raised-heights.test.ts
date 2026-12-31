import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { buildGround, type Ground } from '../../src/map/ground';
import { readHeights } from '../../src/map/heights';
import { metre } from '../../src/map/view';

const data = (file: string) => readFileSync(new URL(`../../public/data/${file}`, import.meta.url));

/**
 * The height in metres of the drawn triangle at a point of the map. Beside the region, where no triangle is,
 * that of the closest side of the ground.
 */
function drawnHeight({ corners, triangles, walls }: Ground, x: number, y: number) {
  for (let at = 0; at < triangles.length; at += 3) {
    const [a, b, c] = [triangles[at]! * 3, triangles[at + 1]! * 3, triangles[at + 2]! * 3];
    // A cell is about 1.45 units wide, so a triangle with its first corner farther off cannot hold the point.
    if (Math.abs(corners[a]! - x) > 2 || Math.abs(corners[a + 2]! - y) > 2) continue;
    const [ax, ay, bx, by, cx, cy] = [a, a + 2, b, b + 2, c, c + 2].map((i) => corners[i]!) as [number, number, number, number, number, number];
    const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    const toB = ((x - ax) * (cy - ay) - (cx - ax) * (y - ay)) / area;
    const toC = ((bx - ax) * (y - ay) - (x - ax) * (by - ay)) / area;
    if (Math.min(1 - toB - toC, toB, toC) < -1e-6) continue;
    const height = ((1 - toB - toC) * corners[a + 1]! + toB * corners[b + 1]! + toC * corners[c + 1]!) / metre;
    return { height, isOnTriangle: true };
  }
  // The first and third corner of each side wall are the ends of a piece of the edge.
  let closest = Infinity;
  let height = 0;
  for (let at = 0; at < walls.length; at += 18) {
    const [fromX, fromUp, fromY, toX, toUp, toY] = [0, 1, 2, 6, 7, 8].map((i) => walls[at + i]!) as [number, number, number, number, number, number];
    const share = ((x - fromX) * (toX - fromX) + (y - fromY) * (toY - fromY)) / ((toX - fromX) ** 2 + (toY - fromY) ** 2);
    const part = Math.max(0, Math.min(1, share));
    const way = Math.hypot(fromX + part * (toX - fromX) - x, fromY + part * (toY - fromY) - y);
    if (way < closest) {
      closest = way;
      height = (fromUp + part * (toUp - fromUp)) / metre;
    }
  }
  return { height, isOnTriangle: false };
}

// A new release may hold some places that no ground can meet, so a few may be off.
test('the ground that the browser builds meets the known heights', { timeout: 60_000 }, async () => {
  const places: { name: string[]; x: number[]; y: number[]; height: number[] } = JSON.parse(String(data('above.json')));
  const ground = buildGround(await readHeights(new Response(data('raised-heights.bin'))), 1);

  const onTriangle = { count: 0, close: 0 };
  const besideRegion = { count: 0, close: 0 };
  const far: string[] = [];
  places.name.forEach((name, at) => {
    const drawn = drawnHeight(ground, places.x[at]!, places.y[at]!);
    const off = drawn.height - places.height[at]!;
    const group = drawn.isOnTriangle ? onTriangle : besideRegion;
    group.count++;
    if (Math.abs(off) <= 3) group.close++;
    else far.push(`${name} ${off.toFixed(1)} m${drawn.isOnTriangle ? '' : ' beside the region'}`);
  });

  const message = `off by more than 3 m: ${far.join(', ')}`;
  expect(places.name.length).toBeGreaterThan(100);
  expect(onTriangle.close, message).toBeGreaterThanOrEqual(0.95 * onTriangle.count);
  expect(besideRegion.close, message).toBeGreaterThanOrEqual(0.9 * besideRegion.count);
});
