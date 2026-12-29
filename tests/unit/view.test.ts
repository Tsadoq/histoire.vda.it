import { expect, test } from 'vitest';
import { matrixOf, startLens, startTop, type View } from '../../src/map/view';
import { onScreen } from './on-screen';

const width = 1000;
const height = 600;
const lens = { focal: 800, x: 420, y: 330 };
const target: View = { x: 300, y: 200, height: 10, distance: 400, azimuth: 0, pitch: 0, right: 0, down: 0 };

/** Where a point lands, given as so many units east, up and south of the point looked at. */
function place(view: Partial<View>, east: number, up: number, south: number) {
  const matrix = matrixOf({ ...target, ...view }, lens, width, height);
  return onScreen(matrix, width, height, [target.x + east, target.height + up, target.y + south]);
}

function expectPlace(view: Partial<View>, [east, up, south]: [number, number, number], x: number, y: number) {
  const found = place(view, east, up, south);
  expect(found.x).toBeCloseTo(x, 1);
  expect(found.y).toBeCloseTo(y, 1);
}

test('the point looked at lands where the lens puts it, from every side', () => {
  for (const view of [{}, { azimuth: 2, pitch: 0.4 }, { azimuth: -1, pitch: 1.5, distance: 90 }]) {
    expectPlace(view, [0, 0, 0], lens.x, lens.y);
  }
});

test('without a shift the matrix has these numbers', () => {
  const matrix = matrixOf({ ...target, azimuth: 0.7, pitch: 0.9 }, lens, width, height);
  const numbers = [
    [1.28782, -1.305643, -0.413475, -0.4004521],
    [0.1253323, 1.735959, -0.8088009, -0.7833269],
    [-0.954679, -1.550114, -0.4908948, -0.4754335],
    [-260.6635, 644.3561, 578.2769, 623.0556],
  ].flat();
  matrix.forEach((number, at) => expect(number, `number ${at}`).toBeCloseTo(numbers[at]!, 3));
});

test('a shift moves the whole picture by so many pixels to the right and down', () => {
  for (const view of [{}, { azimuth: 2, pitch: 0.4 }, { azimuth: -1, pitch: 1.5, distance: 90 }]) {
    expectPlace({ ...view, right: -120, down: 45 }, [0, 0, 0], lens.x - 120, lens.y + 45);
    // Also what is nearer or farther away, and as deep as before.
    const before = place(view, 12, 5, 30);
    const after = place({ ...view, right: -120, down: 45 }, 12, 5, 30);
    expect(after.x).toBeCloseTo(before.x - 120, 1);
    expect(after.y).toBeCloseTo(before.y + 45, 1);
    expect(after.depth).toBeCloseTo(before.depth, 5);
  }
});

test('one unit is as large as the focal length over the distance', () => {
  // From the south, level with the ground: 800 / 400 pixels a unit, and 800 / 300 for what is 100 nearer.
  expectPlace({}, [10, 0, 0], lens.x + 20, lens.y);
  expectPlace({}, [0, 10, 0], lens.x, lens.y - 20);
  expectPlace({}, [30, 30, 100], lens.x + 80, lens.y - 80);
});

test('the camera tilts and turns', () => {
  // From straight above, south is down; from the east, north is to the right.
  expectPlace({ pitch: Math.PI / 2 }, [10, 0, 10], lens.x + 20, lens.y + 20);
  expectPlace({ azimuth: Math.PI / 2 }, [0, 10, -10], lens.x + 20, lens.y - 20);
  // From above and the east, where what lies to the east is nearer and lower on the screen.
  const [cos, sin] = [Math.cos(0.5), Math.sin(0.5)];
  const scale = lens.focal / (target.distance - 50 * cos);
  expectPlace({ azimuth: Math.PI / 2, pitch: 0.5 }, [50, 0, 0], lens.x, lens.y + 50 * sin * scale);
});

test('nothing between the camera and the far side of the valley is cut off', () => {
  // `depth` runs from -1 to 1; what is outside is not drawn. Seen from the south, south is towards the camera.
  expect(place({}, 0, 0, 0.91 * 400).depth).toBeGreaterThan(-1);
  expect(place({}, 0, 0, 0.93 * 400).depth).toBeLessThan(-1);
  expect(place({}, 0, 0, -1590).depth).toBeLessThan(1);
  expect(place({}, 0, 0, -1610).depth).toBeGreaterThan(1);
  // Close to the ground the nearest 2 units go.
  expect(place({ distance: 10 }, 0, 0, 7.9).depth).toBeGreaterThan(-1);
  expect(place({ distance: 10 }, 0, 0, 8.1).depth).toBeLessThan(-1);
});

test('the start picture fills the space below the header as far as its shape allows', () => {
  const picture = { width: 200, height: 100, lens: { focal: 300, x: 90, y: 60 } };

  // Too high, then too wide: the rest is shared between both sides.
  expect(startLens(picture, 400, startTop + 300)).toEqual({ focal: 600, x: 180, y: startTop + 50 + 120 });
  expect(startLens(picture, 1000, startTop + 300)).toEqual({ focal: 900, x: 200 + 270, y: startTop + 180 });
  expect(startLens(picture, 400, startTop - 10).focal).toBe(0);
});
