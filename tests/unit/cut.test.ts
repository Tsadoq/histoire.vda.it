import { readFileSync } from 'node:fs';
import { expect, test, vi } from 'vitest';
import { bestDirection, buildCut } from '../../src/map/cut';
import { buildGround, mapSize } from '../../src/map/ground';
import { readHeights, type Heights } from '../../src/map/heights';
import { createSurface, type Place, type Surface } from '../../src/map/surface';
import { metre } from '../../src/map/view';

// Thousands of cuts take some seconds on a busy machine.
vi.setConfig({ testTimeout: 30_000 });

const data = (file: string) => readFileSync(new URL(`../../public/data/${file}`, import.meta.url));

const heights = await readHeights(new Response(data('heights.bin')));
const surface = createSurface(heights, buildGround(heights, 1).walls);

/** The heights in metres of the four cells around a place, 0 outside the region, and how to weigh them. */
function cellsAround({ columns, rows, metres }: Heights, { x, y }: Place) {
  const [column, row] = [(x / mapSize.width) * (columns - 1), (y / mapSize.height) * (rows - 1)];
  const [left, top] = [Math.floor(column), Math.floor(row)];
  const [u, v] = [column - left, row - top];
  const at = (c: number, r: number) => (c < 0 || r < 0 || c >= columns || r >= rows ? 0 : metres[r * columns + c]!);
  return [
    { height: at(left, top), weight: (1 - u) * (1 - v) },
    { height: at(left + 1, top), weight: u * (1 - v) },
    { height: at(left, top + 1), weight: (1 - u) * v },
    { height: at(left + 1, top + 1), weight: u * v },
  ];
}

/** The height of the grid in metres between its cells; nothing where one of them lies outside. */
function gridHeight(place: Place, grid = heights) {
  const cells = cellsAround(grid, place);
  if (cells.some(({ height }) => !height)) return undefined;
  return cells.reduce((sum, { height, weight }) => sum + height * weight, 0);
}

const names = (() => {
  const { id, x, y }: { id: string[]; x: (number | null)[]; y: (number | null)[] } = JSON.parse(String(data('names.json')));
  return id
    .flatMap((id, at) => (x[at] == null || y[at] == null ? [] : [{ id, x: x[at], y: y[at] }]))
    .filter((place) => cellsAround(heights, place).some(({ height }) => height));
})();

/** So far to the right of the name, seen from the side to which the cut opens. */
const beside = ({ x, y }: Place, direction: number, way: number): Place => ({
  x: x + Math.cos(direction) * way,
  y: y - Math.sin(direction) * way,
});

/** The outline of the wall that runs through the name: how high it is drawn, in metres, so far to its right. */
function wallOf(corners: Float32Array, name: Place, direction: number) {
  const [sin, cos] = [Math.sin(direction), Math.cos(direction)];
  const sides: { from: number; to: number; low: number; high: number }[] = [];
  for (let at = 0; at < corners.length; at += 12) {
    const triangle = [0, 4, 8].map((corner) => {
      const [x, height, y] = [corners[at + corner]!, corners[at + corner + 1]!, corners[at + corner + 2]!];
      return {
        way: (x - name.x) * cos - (y - name.y) * sin,
        before: (x - name.x) * sin + (y - name.y) * cos,
        height: height / metre,
      };
    });
    if (triangle.some(({ before }) => Math.abs(before) > 0.01)) continue;
    triangle.forEach((a, corner) => {
      const [from, to] = [a, triangle[(corner + 1) % 3]!].sort((one, other) => one.way - other.way) as [typeof a, typeof a];
      sides.push({ from: from.way, to: to.way, low: from.height, high: to.height });
    });
  }
  return {
    reach: Math.max(0, ...sides.map(({ to }) => to)),
    heightAt: (way: number) =>
      Math.max(
        ...sides
          .filter(({ from, to }) => from <= way + 1e-3 && to >= way - 1e-3)
          .map(({ from, to, low, high }) => (to - from < 1e-3 ? Math.max(low, high) : low + ((high - low) * (way - from)) / (to - from))),
      ),
  };
}

test('the wall is as high at the name as the ground', () => {
  expect(names.length).toBeGreaterThan(1000);
  const wrong = names.flatMap((name, at) => {
    // Every name in another direction, all around.
    const direction = (at * 7 * Math.PI) / 180;
    const drawn = wallOf(buildCut(surface, name, direction).corners, name, direction).heightAt(0);
    // On the border, only the cells inside the region say how high the ground is.
    const inside = cellsAround(heights, name).flatMap(({ height }) => height || []);
    const exact = gridHeight(name);
    const [low, high] = exact === undefined ? [Math.min(...inside), Math.max(...inside)] : [exact, exact];
    return drawn >= low - 1 && drawn <= high + 1 ? [] : [`${name.id}: ${drawn}, not ${low} to ${high}`];
  });
  expect(wrong.slice(0, 5), `${wrong.length} wrong heights`).toEqual([]);
});

test('the wall follows the ground on both sides of the name and ends with the region', () => {
  for (const name of names.filter((_, at) => at % 20 === 0)) {
    for (const direction of [0, 0.7, 2, -2.5]) {
      const { corners, floor } = buildCut(surface, name, direction);
      const wall = wallOf(corners, name, direction);
      const isOutside = (way: number) => cellsAround(heights, beside(name, direction, way)).every(({ height }) => !height);
      // As far as 2 km to each side, where the region does not end before.
      for (let way = -22; way <= 22; way += 1.7) {
        const expected = gridHeight(beside(name, direction, way));
        const place = `${name.id}, ${direction}, ${way}`;
        if (expected !== undefined) expect(Math.abs(wall.heightAt(way) - expected), place).toBeLessThan(25);
        // The last piece of the wall may end a little beyond the border.
        const around = Array.from({ length: 41 }, (_, at) => way - 1 + at / 20);
        if (around.every(isOutside)) expect(wall.heightAt(way), place).toBeLessThanOrEqual(floor / metre + 1);
      }
    }
  }
});

test('the cut starts in the direction with the largest difference in height', () => {
  const difference = (name: Place, direction: number, reach: number) => {
    let [low, high] = [Infinity, -Infinity];
    for (let step = -40; step <= 40; step++) {
      const height = gridHeight(beside(name, direction, (step / 40) * reach));
      // Too near the border to tell.
      if (height === undefined) return NaN;
      low = Math.min(low, height);
      high = Math.max(high, height);
    }
    return high - low;
  };

  let compared = 0;
  for (const name of names.filter((_, at) => at % 10 === 0)) {
    const direction = bestDirection(surface, name, 0);
    const { reach } = wallOf(buildCut(surface, name, direction).corners, name, direction);
    expect(reach, name.id).toBeGreaterThan(0);
    const all = Array.from({ length: 180 }, (_, degrees) => difference(name, (degrees * Math.PI) / 180, reach));
    if (all.some(Number.isNaN)) continue;
    compared++;
    expect(difference(name, direction, reach) / Math.max(...all), name.id).toBeGreaterThan(0.95);
  }
  expect(compared).toBeGreaterThan(100);
});

test('the border of the region does not count as a difference in height', () => {
  const [columns, rows] = [690, 446];
  // The ground rises gently to the south, and ends 15 map units east of the name.
  const metres = Uint16Array.from({ length: columns * rows }, (_, cell) =>
    cell % columns > 355 ? 0 : 1000 + Math.floor(cell / columns / 2),
  );
  const slope: Heights = { columns, rows, metres };
  const direction = bestDirection(createSurface(slope, buildGround(slope, 1).walls), { x: 500, y: 300 }, 0);
  // The wall runs from north to south, so it is seen from the east or the west.
  expect(Math.abs(Math.cos(direction))).toBeLessThan(0.25);
});

/** The heights in map units along the wall through a place, 0 outside the region. */
function heightsAlong(ground: Surface, name: Place, direction: number, reach: number) {
  return Array.from({ length: 101 }, (_, at) => {
    const { x, y } = beside(name, direction, (at / 50 - 1) * reach);
    return ground.height(x, y);
  });
}

test('where the whole wall lies in the region in every direction, only the difference in height counts', () => {
  const directions = Array.from({ length: 180 }, (_, degrees) => (degrees * Math.PI) / 180);
  const difference = (heights: number[]) => Math.max(...heights) - Math.min(...heights);
  let compared = 0;
  for (const name of names.filter((_, at) => at % 10 === 0)) {
    const best = bestDirection(surface, name, 0);
    const { reach } = buildCut(surface, name, best);
    const walls = directions.map((direction) => heightsAlong(surface, name, direction, reach));
    if (!walls.flat().every(Boolean)) continue;
    compared++;
    const chosen = difference(heightsAlong(surface, name, best, reach));
    expect(chosen / Math.max(...walls.map(difference)), name.id).toBeGreaterThan(0.98);
  }
  expect(compared).toBeGreaterThan(50);
});

/** Ground whose height in metres is given for each place, 0 outside the region. */
const groundOf = (heightAt: (x: number, y: number) => number): Surface => ({
  ...surface,
  height: (x, y) => heightAt(x, y) * metre,
});

test('half a wall counts half', () => {
  const name = { x: 500, y: 300 };
  // It rises by 800 m along the whole wall from south to north, and by so much to the west; the east lies outside.
  const risingWest = (rise: number) =>
    groundOf((x, y) => (x > 500.01 ? 0 : 2000 + ((300 - y) / 68) * 800 + ((500 - x) / 34) * rise));
  expect(Math.abs(Math.cos(bestDirection(risingWest(1000), name, 0))), '1,000 m to the west').toBeLessThan(0.1);
  expect(Math.abs(Math.cos(bestDirection(risingWest(2000), name, 0))), '2,000 m to the west').toBeGreaterThan(0.9);
});

test('a sliver of wall does not decide', () => {
  // The whole wall from north to south rises by 300 m; to the east there is ground for one step only, 3,000 m higher.
  const ground = groundOf((x, y) => {
    if (Math.abs(x - 500) < 0.01) return 2000 + ((300 - y) / 68) * 300;
    return Math.abs(y - 300) < 0.01 && x > 500 && x < 501 ? 5000 : 0;
  });
  expect(Math.abs(Math.cos(bestDirection(ground, { x: 500, y: 300 }, 0)))).toBeLessThan(0.01);
});

test('at the Grandes Jorasses, on the border, nearly the whole wall lies in the region', () => {
  const grandesJorasses = { x: 168.4, y: 139.5 };
  const { direction, reach } = buildCut(surface, grandesJorasses, bestDirection(surface, grandesJorasses, 0));
  const wall = heightsAlong(surface, grandesJorasses, direction, reach);
  expect(wall.filter((height) => !height).length).toBeLessThan(5);
});

test('the cut opens on the side from which the visitor looks', () => {
  const name = { x: 500, y: 300 };
  const best = bestDirection(surface, name, 0);
  for (const azimuth of [0, 60, 120, 180, -120, -60].map((degrees) => (degrees * Math.PI) / 180)) {
    const direction = bestDirection(surface, name, azimuth);
    expect(Math.cos(direction - azimuth), `seen from ${azimuth}`).toBeGreaterThanOrEqual(0);
    expect(Math.sin(direction - best), 'the same wall').toBeCloseTo(0);
  }
});

test('the walls stand around the opened ground, from the floor up to the ground', () => {
  for (const name of names.filter((_, at) => at % 100 === 0)) {
    const direction = 2.5;
    const cut = buildCut(surface, name, direction);
    const { corners, profileCorners, floor, reach, depth } = cut;

    let lowest = Infinity;
    const wrong: string[] = [];
    /** Which sides have a wall all the way, looked at in ten places of each. */
    const pieces = { profile: new Set(), left: new Set(), right: new Set(), front: new Set() };
    /** From where to where the profile and the two side walls go. */
    const ends = { profile: [Infinity, -Infinity], left: [Infinity, -Infinity], right: [Infinity, -Infinity] };
    for (let corner = 0; corner < corners.length / 4; corner++) {
      const [x, height, y, way] = corners.subarray(corner * 4) as unknown as [number, number, number, number];
      const right = (x - name.x) * Math.cos(direction) - (y - name.y) * Math.sin(direction);
      const before = (x - name.x) * Math.sin(direction) + (y - name.y) * Math.cos(direction);

      const isProfile = Math.abs(before) < 0.01;
      const isEdge = Math.abs(Math.abs(right) - reach) < 0.01 || Math.abs(before - depth) < 0.01;
      const ground = surface.height(x, y);
      const top = height + way;
      const isRight =
        (corner < profileCorners ? isProfile : isEdge) &&
        (way < 0.001 || Math.abs(height - floor) < 0.001) &&
        (!ground || Math.abs(top - Math.max(floor, ground)) < 0.01);
      if (!isRight) wrong.push(`corner ${corner} at ${right}, ${before}: ${height} and ${way}, ground ${ground}`);
      const across = Math.floor(((right + reach) / reach) * 5);
      const along = Math.floor((before / depth) * 10);
      const side = corner < profileCorners ? 'profile' : Math.abs(Math.abs(right) - reach) > 0.01 ? 'front' : right < 0 ? 'left' : 'right';
      pieces[side].add(side === 'profile' || side === 'front' ? across : along);
      if (side !== 'front') {
        const at = side === 'profile' ? right : before;
        ends[side] = [Math.min(ends[side][0]!, at), Math.max(ends[side][1]!, at)];
      }
      if (isProfile && ground) lowest = Math.min(lowest, ground);
    }
    expect(wrong.slice(0, 3), `${name.id}: ${wrong.length} wrong corners`).toEqual([]);
    for (const [side, places] of Object.entries(pieces)) {
      expect([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].filter((place) => !places.has(place)), `${name.id}: gaps ${side}`).toEqual([]);
    }
    const all = [...ends.profile, ...ends.left, ...ends.right];
    [-reach, reach, 0, depth, 0, depth].forEach((end, at) => expect(all[at], `${name.id}, ${at}`).toBeCloseTo(end, 2));
    // Even the lowest place of the profile has some wall below it, but not much more than that.
    expect(floor).toBeLessThan(lowest - 3);
    expect(floor).toBeGreaterThan(lowest - 12);
    expect(floor).toBeGreaterThanOrEqual(0);
  }
});

test('the edges of the profile go from the floor to the ground, as far as the region goes', () => {
  // On the border: in this direction half of the wall lies outside.
  const { edges, floor } = buildCut(surface, { x: 168.4, y: 139.5 }, (130 * Math.PI) / 180);
  const share = edges.length / buildCut(surface, { x: 500, y: 300 }, 0).edges.length;
  expect(share).toBeGreaterThan(0.4);
  expect(share).toBeLessThan(0.7);
  const upper = edges.filter(({ x, y, height }) => {
    const ground = surface.height(x, y);
    expect(ground).toBeGreaterThan(0);
    return Math.abs(height - Math.max(floor, ground)) < 0.005;
  });
  const lower = edges.filter(({ height }) => Math.abs(height - floor) < 0.005);
  expect(upper.length).toBeGreaterThanOrEqual(edges.length / 2);
  expect(lower.length).toBeGreaterThanOrEqual(edges.length / 2);
  expect(new Set([...upper, ...lower]).size).toBe(edges.length);
});

test('the cut covers the ground from the wall towards the visitor, and none behind or beside it', () => {
  const name = { x: 500, y: 300 };
  for (const direction of [0, 0.7, -2.5]) {
    const cut = buildCut(surface, name, direction);
    const covers = (right: number, before: number) => {
      const { x, y } = beside(name, direction, right);
      return cut.covers(x + Math.sin(direction) * before, y + Math.cos(direction) * before);
    };
    const [side, front] = [cut.reach, cut.depth];
    for (const [right, before] of [[0, 1], [side - 1, 1], [1 - side, 1], [0, front - 1], [side - 1, front - 1]] as const) {
      expect(covers(right, before), `${right}, ${before}`).toBe(true);
    }
    for (const [right, before] of [[0, -1], [side + 1, 1], [-side - 1, 1], [0, front + 1], [side - 1, -1]] as const) {
      expect(covers(right, before), `${right}, ${before}`).toBe(false);
    }
  }
});
