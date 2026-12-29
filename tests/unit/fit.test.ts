import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createCamera, farthestForAll, type Goal } from '../../src/map/camera';
import { fitPlaces, type Part } from '../../src/map/fit';
import { buildGround } from '../../src/map/ground';
import { createSurface } from '../../src/map/surface';
import { matrixOf, startLens, starts, type View } from '../../src/map/view';
import { onScreen } from './on-screen';

type Place = readonly [x: number, y: number];

function build(metresOf: (y: number) => number) {
  const [columns, rows] = [201, 130];
  const metres = Uint16Array.from({ length: columns * rows }, (_, cell) =>
    metresOf((Math.floor(cell / columns) / (rows - 1)) * 646.505),
  );
  const heights = { columns, rows, metres };
  return createSurface(heights, buildGround(heights, 1).walls);
}

/** High in the north, low in the south, with a ridge of 3,000 m from the west to the east. */
const valley = build((y) => 2500 - 3 * y + 1500 * Math.max(0, 1 - Math.abs(y - 330) / 30));

beforeEach(() => vi.stubGlobal('matchMedia', () => ({ matches: true })));
afterEach(() => vi.unstubAllGlobals());

/** The pixels that the point of the chosen name needs on every side, close by. */
const room = 15;

/** A map on a screen, and on it the part that a card leaves free. */
const screens = {
  wide: { size: { width: 1440, height: 900 }, part: { left: 0, top: 72, right: 936, bottom: 900 } },
  upright: { size: { width: 390, height: 780 }, part: { left: 0, top: 72, right: 390, bottom: 390 } },
  side: { size: { width: 844, height: 390 }, part: { left: 0, top: 62, right: 398, bottom: 390 } },
  'card at the left': { size: { width: 1440, height: 900 }, part: { left: 504, top: 72, right: 1440, bottom: 900 } },
};

function open({ size, part }: { size: { width: number; height: number }; part: Part }, from?: Goal, surface = valley) {
  const start = size.width > 860 ? starts.wide : starts.small;
  const lens = startLens(start.picture, size.width, size.height);
  const camera = createCamera({ surface, home: () => start.view, lens: () => lens, size: () => size, changed: () => {} });
  if (from) camera.fly(from);
  const spotOf = (view: View, [x, y]: Place) =>
    onScreen(matrixOf(view, lens, size.width, size.height), size.width, size.height, [x, surface.height(x, y), y]);
  return {
    camera,
    part,
    lens,
    farthest: 2 * start.view.distance,
    fit: (places: readonly Place[], side?: { azimuth: number; pitch: number }) =>
      fitPlaces(places.map(([x, y]) => ({ x, y, height: surface.height(x, y) })), part, { camera, lens, size }, side),
    spotsOf: (places: readonly Place[]) => places.map((place) => spotOf(camera.viewAt(0), place)),
    /** Which of the places a flight there leaves out of the part, or too close to its edge for their points. */
    hiddenAfter(goal: Goal, places: readonly Place[]) {
      camera.fly(goal, 0, farthestForAll);
      const view = camera.viewAt(0);
      return places.filter((place) => {
        const { x, y } = spotOf(view, place);
        return !(x >= part.left + room && x <= part.right - room && y >= part.top + room && y <= part.bottom - room);
      });
    },
  };
}

/** Between them these are stopped by every edge of the part. */
const groups: Record<string, Place[]> = {
  'from the west to the east': [[330, 400], [690, 420], [500, 440]],
  'from the south-west to the north-east': [[330, 500], [690, 200]],
  'from the south-east to the north-west': [[690, 500], [330, 200]],
  'from the north to the south': [[480, 180], [500, 520], [520, 300]],
  'with one name far in the north': [[400, 460], [430, 470], [600, 480], [500, 200]],
  'with one name far in the south': [[400, 200], [430, 210], [600, 190], [500, 500]],
  'on both sides of a ridge': [[450, 300], [560, 360]],
};

for (const [screen, setting] of Object.entries(screens)) {
  for (const [what, places] of Object.entries(groups)) {
    test(`${screen}: places ${what} all show in the part, from as close as they can`, () => {
      // Wherever the map was before.
      const { fit, hiddenAfter } = open(setting, { x: 200, y: 300, distance: 300, azimuth: 2, pitch: 1.4, right: 90, down: -60 });
      const goal = fit(places);
      expect(hiddenAfter(goal, places)).toEqual([]);
      expect(hiddenAfter({ ...goal, distance: goal.distance! * 0.85 }, places)).not.toEqual([]);
    });
  }

  test(`${screen}: the places stand in the middle of the part, with the north above`, () => {
    const { camera, fit, part, spotsOf } = open(setting, { azimuth: 2, right: 90, down: -60 });
    for (const places of [groups['from the west to the east']!, groups['from the north to the south']!]) {
      camera.fly(fit(places));
      expect(camera.viewAt(0).azimuth).toBe(0);
      const spots = spotsOf(places);
      const middle = (values: number[]) => (Math.min(...values) + Math.max(...values)) / 2;
      expect(middle(spots.map(({ x }) => x))).toBeCloseTo((part.left + part.right) / 2);
      expect(middle(spots.map(({ y }) => y))).toBeCloseTo((part.top + part.bottom) / 2);
    }
  });

  test(`${screen}: from another side the places show too, from as close as they can`, () => {
    const { camera, fit, hiddenAfter } = open(setting);
    const [side, places] = [{ azimuth: 2, pitch: 1.1 }, groups['from the south-west to the north-east']!];
    const goal = fit(places, side);
    expect(hiddenAfter(goal, places)).toEqual([]);
    expect(camera.viewAt(0)).toMatchObject(side);
    expect(hiddenAfter({ ...goal, distance: goal.distance! * 0.85 }, places)).not.toEqual([]);
  });

  test(`${screen}: places too far apart give the farthest view`, () => {
    // No part is large enough for all of the region.
    const { camera, farthest, fit } = open({ ...setting, part: { left: 10, top: 80, right: 130, bottom: 160 } });
    camera.fly(fit([[5, 330], [995, 330], [500, 10], [500, 640]]), 0, farthestForAll);
    expect(camera.viewAt(0).distance).toBeCloseTo(farthest);
  });

  test(`${screen}: one place, or two close together, show with at least 90 units around them`, () => {
    for (const places of [[[500, 430]], [[500, 430], [500, 430]], [[500, 430], [501, 430]]] as Place[][]) {
      const { camera, fit, hiddenAfter, lens, part } = open(setting);
      const goal = fit(places);
      expect(hiddenAfter(goal, places)).toEqual([]);
      const { distance } = camera.viewAt(0);
      const across = ((part.right - part.left) * distance) / lens.focal;
      expect(across).toBeGreaterThanOrEqual(90 - 1e-6);
      // Close all the same, and no closer than the camera goes.
      expect(distance).toBeLessThan(Math.max(70, (120 * lens.focal) / (part.right - part.left)) + 1);
    }
  });
}

test('places show in the part also where a mountain in the south lifts the camera', () => {
  const steep = build((y) => (y < 400 ? 300 : 15_000));
  const places: Place[] = [[500, 250], [510, 340]];
  const { camera, fit, hiddenAfter } = open(screens.upright, {}, steep);
  expect(hiddenAfter(fit(places), places)).toEqual([]);
  // As flat as elsewhere, the mountain would stand in the way.
  const flat = open(screens.upright);
  flat.camera.fly(flat.fit(places));
  expect(camera.viewAt(0).pitch).toBeGreaterThan(flat.camera.viewAt(0).pitch + 0.1);
});

test('a part or a canvas without a size still ends in a view', () => {
  const { size } = screens.wide;
  const { width, height } = size;
  const nothing = { width: 0, height: 0 };
  for (const setting of [
    { size, part: { left: 0, top: 0, right: 0, bottom: 0 } },
    { size, part: { left: 400, top: 300, right: 400, bottom: 800 } },
    { size, part: { left: 400, top: 300, right: 800, bottom: 300 } },
    { size, part: { left: 800, top: 800, right: 400, bottom: 300 } },
    { size, part: { left: width, top: height, right: width + 40, bottom: height + 40 } },
    { size: nothing, part: { left: 0, top: 0, right: 0, bottom: 0 } },
    { size: nothing, part: screens.wide.part },
    { size: { width, height: 0 }, part: { left: 0, top: 0, right: width, bottom: 0 } },
  ]) {
    const { camera, fit } = open(setting);
    camera.fly(fit([[500, 430], [600, 300]]));
    const view = camera.viewAt(0);
    expect(Object.values(view).every(Number.isFinite), JSON.stringify([setting, view])).toBe(true);
  }
});
