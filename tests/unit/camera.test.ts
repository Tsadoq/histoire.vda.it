import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createCamera, farthestForAll, type Goal } from '../../src/map/camera';
import { buildGround, mapSize } from '../../src/map/ground';
import { readHeights } from '../../src/map/heights';
import { createSurface } from '../../src/map/surface';
import { matrixOf, metre, startLens, starts, type View } from '../../src/map/view';
import { onScreen } from './on-screen';

/** A plain at 500 m with a mountain ridge, 3,000 m high, that crosses it aslant. */
const heightAt = ({ x, y }: { x: number; y: number }) =>
  500 + 2500 * Math.max(0, 1 - Math.abs((x - 500) * 0.6 + (y - 400) * 0.8) / 30);
const columns = 401;
const rows = 260;
const metres = Uint16Array.from({ length: columns * rows }, (_, cell) =>
  heightAt({ x: (cell % columns) * 2.5, y: (Math.floor(cell / columns) / (rows - 1)) * 646.505 }),
);
const heights = { columns, rows, metres };
const surface = createSurface(heights, buildGround(heights, 1).walls);
let motion: 'reduce' | 'no-preference';
let now: number;
beforeEach(() => {
  motion = 'reduce';
  now = 0;
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes(motion) }));
  vi.spyOn(performance, 'now').mockImplementation(() => now);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const lens = { focal: 1500, x: 500, y: 400 };
const wideCanvas = { width: 1000, height: 800 };

function open(goal?: Goal) {
  let home = starts.wide.view;
  let size = wideCanvas;
  const changed = vi.fn();
  const camera = createCamera({ surface, home: () => home, lens: () => lens, size: () => size, changed });
  if (goal) camera.fly(goal);
  changed.mockClear();
  return {
    ...camera,
    changed,
    view: () => camera.viewAt(now),
    resizeTo: (next: typeof size) => (size = next),
    crossTo: (screen: keyof typeof starts) => (home = starts[screen].view),
  };
}

/** Where the camera stands, and a place on the way from there to the point it looks at. */
function placeOnWay({ x, y, height, distance, azimuth, pitch }: View, share = 1) {
  const reach = share * distance * Math.cos(pitch);
  return { x: x + Math.sin(azimuth) * reach, y: y + Math.cos(azimuth) * reach, height: height + share * distance * Math.sin(pitch) };
}

function expectAboveGround(view: View) {
  const eye = placeOnWay(view);
  // The picture leaves out the first 0.08 of the way, so ground right before the camera would have a hole.
  expect(eye.height, JSON.stringify(view)).toBeGreaterThan(heightAt(eye) * metre + 0.03 * view.distance);
  for (const share of [0.8, 0.9]) {
    const place = placeOnWay(view, share);
    expect(place.height, JSON.stringify(view)).toBeGreaterThan(heightAt(place) * metre);
  }
}

/** Close, and as flat as the view goes. */
const low = { distance: 70, pitch: 0 };

test('the camera never stands inside a mountain or looks through one right before it', () => {
  const { fly, view } = open();
  const pitches: number[] = [];
  for (const distance of [70, 120, 250]) {
    for (let y = 200; y <= 600; y += 5) {
      for (let azimuth = 0; azimuth < 6; azimuth += 0.5) {
        fly({ x: 500, y, azimuth, pitch: 0, distance });
        expectAboveGround(view());
        pitches.push(view().pitch);
      }
    }
  }
  // It is lifted only where a mountain asks for it.
  const flattest = Math.min(...pitches);
  expect(flattest).toBeLessThan(0.35);
  expect(pitches.filter((pitch) => pitch === flattest).length).toBeGreaterThan(pitches.length / 2);
});

test('the camera stays above the mountains while it flies over them', () => {
  const { fly, view } = open({ ...low, y: 300 });
  motion = 'no-preference';
  fly({ y: 500 }, 1000);
  for (now = 0; now <= 1000; now += 10) expectAboveGround(view());
  expect(view().y).toBeCloseTo(500);
});

test('behind a mountain the view gets steeper, and flat again when the map moves on', () => {
  const { fly, grab, view } = open({ ...low, y: 250 });
  const { pitch } = view();
  fly({ y: 345 });
  expect(view().pitch).toBeGreaterThan(pitch + 0.3);

  // Small steps, as in a drag with the mouse.
  for (let step = 0; step < 100 && view().y > 250; step++) grab([500, 400], [500, 430]);
  expect(view().y).toBeLessThan(250);
  expect(view().pitch).toBe(pitch);
});

test('a tilt goes on from what the visitor sees, also where a mountain lifted the camera', () => {
  const { turn, view } = open({ ...low, y: 345 });
  const lifted = view().pitch;
  turn(0, 0.1);
  expect(view().pitch).toBeCloseTo(lifted + 0.1);
  turn(0.2, 0);
  expect(view().azimuth).toBeCloseTo(0.2);
});

test('no tilt lays the view level or turns it over', () => {
  const { turn, view } = open(onPlain);
  for (let step = 0; step < 20; step++) turn(0, -0.1);
  expect(view().pitch).toBeGreaterThan(0.05);
  for (let step = 0; step < 40; step++) turn(0, 0.1);
  expect(view().pitch).toBeGreaterThan(1.2);
  expect(view().pitch).toBeLessThanOrEqual(Math.PI / 2);
});

test('a view that nobody moved becomes the start view of the other screen', () => {
  const { crossTo, view } = open();
  expect(view()).toEqual(starts.wide.view);
  crossTo('small');
  expect(view()).toEqual(starts.small.view);
  crossTo('wide');
  expect(view()).toEqual(starts.wide.view);
});

test('a moved view keeps its place on the other screen, and shows as much of the valley', () => {
  const { crossTo, flyHome, view } = open({ x: 300, y: 250, azimuth: 0.5, pitch: 1.2, distance: starts.wide.view.distance / 4 });
  crossTo('small');
  const { height, ...moved } = view();
  const expected = { x: 300, y: 250, azimuth: 0.5, pitch: 1.2, distance: starts.small.view.distance / 4 };
  for (const part of ['x', 'y', 'azimuth', 'pitch', 'distance'] as const) expect(moved[part], part).toBeCloseTo(expected[part]);
  // The whole valley is now the one of this screen.
  flyHome();
  expect(view()).toEqual(starts.small.view);
});

test('a flight home during which the screen changes ends in the start view of the other screen', () => {
  const { crossTo, flyHome, view } = open({ x: 300, y: 250, distance: starts.wide.view.distance / 4 });
  motion = 'no-preference';
  flyHome();
  now += 300;
  expect(view().x).not.toBe(starts.wide.view.x);
  crossTo('small');
  view();
  now += 2000;
  expect(view()).toEqual(starts.small.view);
});

test('what is asked for before the first frame on the other screen is done there', () => {
  const [far, half] = [1.35 * starts.small.view.distance, starts.small.view.distance / 2];
  const from = { x: 300, y: 250, distance: starts.wide.view.distance / 4 };
  for (const [what, ask, distance] of [
    ['a flight to a place', ({ fly }) => fly({ distance: half }), half],
    ['a flight as far as it goes', ({ fly }) => fly({ distance: 1e6 }), far],
    ['the flight home', ({ flyHome }) => flyHome(), starts.small.view.distance],
    ['a step', ({ flyBy }) => flyBy({ closer: 0.5 }), half],
  ] as [string, (camera: ReturnType<typeof open>) => void, number][]) {
    for (const wanted of ['reduce', 'no-preference'] as const) {
      motion = 'reduce';
      const camera = open(from);
      camera.view();
      motion = wanted;
      camera.crossTo('small');
      ask(camera);
      camera.view();
      now += 2000;
      expect(camera.view().distance, what).toBeCloseTo(distance);
    }
  }
  const camera = open(from);
  camera.crossTo('small');
  expect(camera.viewOf({ distance: 1e6 }).distance).toBeCloseTo(far);
});

/** Where the place looked at in one view stands on the screen in another, 1000 by 800 pixels large. */
function placeIn(view: View, { x, y, height }: View) {
  return onScreen(matrixOf(view, lens, 1000, 800), 1000, 800, [x, height, y]);
}

/** Where the place looked at stands on the screen. */
const placeOfTarget = (view: View) => placeIn(view, view);

/** Far from the ridge, close enough for the plain below to give the height, and seen from the south-west. */
const onPlain = { x: 500, y: 200, distance: 400, azimuth: -0.7, pitch: 1.1 };

test('the ground under the fingers goes with them, while they also zoom and turn', () => {
  const { changed, grab, view } = open(onPlain);
  const before = view();
  grab([500, 400], [440, 430]);
  grab([440, 430], [560, 370], { closer: 1.5, turn: 0.4 });

  const after = view();
  expect(after.distance).toBeCloseTo(before.distance / 1.5);
  expect(after.azimuth).toBeCloseTo(before.azimuth + 0.4);
  expect(after.pitch).toBeCloseTo(before.pitch);
  const { x, y } = placeIn(after, before);
  expect(Math.hypot(x - 560, y - 370)).toBeLessThan(8);
  expect(changed).toHaveBeenCalledTimes(2);
  // Nothing new, so nothing to draw.
  grab([300, 300], [300, 300]);
  expect(changed).toHaveBeenCalledTimes(2);
});

test('one step of the keyboard or a button changes only what it says', () => {
  const { flyBy, view } = open(onPlain);
  const step = (change: Parameters<typeof flyBy>[0]) => {
    const before = view();
    flyBy(change);
    return [before, view()] as const;
  };

  // What was 60 pixels to the right, and then as many below, is now in the middle.
  for (const move of [[60, 0], [0, 60]] as const) {
    const [start, moved] = step({ move });
    const { x, y } = placeIn(start, moved);
    expect(Math.hypot(x - 500 - move[0], y - 400 - move[1])).toBeLessThan(8);
    expect(moved).toEqual({ ...start, x: moved.x, y: moved.y });
  }

  const [far, near] = step({ closer: 1.6 });
  expect(near).toEqual({ ...far, distance: expect.closeTo(far.distance / 1.6) });
  const [, turned] = step({ turn: 0.2 });
  expect(turned).toEqual({ ...near, azimuth: expect.closeTo(near.azimuth + 0.2) });
  const [, flatter] = step({ tilt: -0.1 });
  expect(flatter).toEqual({ ...turned, pitch: expect.closeTo(turned.pitch - 0.1) });
});

test('steps that follow each other quickly lead as far as slow ones', () => {
  const change = { move: [60, 30], closer: 1.6, turn: 0.2, tilt: -0.1 } as const;
  const afterTwo = (pause: number) => {
    motion = 'reduce';
    const { flyBy, view } = open(onPlain);
    motion = 'no-preference';
    flyBy(change);
    now += pause;
    view();
    flyBy(change);
    now += 1000;
    return view();
  };
  const slow = afterTwo(1000);
  const quick = afterTwo(100);
  for (const part of ['x', 'y', 'distance', 'azimuth', 'pitch'] as const) expect(quick[part], part).toBeCloseTo(slow[part]);
});

test('a flight that asks for less goes on to where the one before was going', () => {
  const { fly, view } = open(onPlain);
  motion = 'no-preference';
  fly({ x: 560, y: 180, distance: 200, azimuth: 1, pitch: 1.3, right: -180, down: -230 });
  now = 100;
  view();
  fly({ azimuth: 1.2 }, 400);
  now = 1000;
  expect(view()).toMatchObject({ x: 560, y: 180, distance: 200, azimuth: 1.2, pitch: 1.3, right: -180, down: -230 });
});

test('a flight goes straight there, the short way round, and asks for frames until it lands', () => {
  const { changed, fly, view } = open({ ...onPlain, azimuth: 2.5 });
  motion = 'no-preference';
  now = 5000;
  const from = view();
  fly({ x: 560, y: 180, distance: 200, azimuth: -2.5, pitch: 1.3 }, 400);
  expect(changed).toHaveBeenCalledTimes(1);
  expect(view().x).toBeCloseTo(from.x);
  expect(Math.cos(view().azimuth - from.azimuth)).toBeCloseTo(1, 4);

  const path: View[] = [];
  for (now = 5050; now < 5400; now += 50) {
    const calls = changed.mock.calls.length;
    path.push(view());
    expect(changed.mock.calls.length).toBe(calls + 1);
  }
  const isBetween = (value: number, one: number, other: number) => value > Math.min(one, other) && value < Math.max(one, other);
  path.forEach((place, i) => {
    const before = path[i - 1] ?? from;
    expect(isBetween(place.x, before.x, 560)).toBe(true);
    expect(isBetween(place.y, before.y, 180)).toBe(true);
    expect(isBetween(place.distance, before.distance, 200)).toBe(true);
    expect(isBetween(place.pitch, before.pitch, 1.3)).toBe(true);
    // From 2.5 to -2.5 it is 1.28 one way round and 5 the other.
    const turned = Math.atan2(Math.sin(place.azimuth - 2.5), Math.cos(place.azimuth - 2.5));
    expect(isBetween(turned, 0, 2 * Math.PI - 5)).toBe(true);
    expect(isBetween((place.x - from.x) / 60, 0, 1)).toBe(true);
    expect((place.y - from.y) / -20).toBeCloseTo((place.x - from.x) / 60);
  });

  now = 5400;
  const calls = changed.mock.calls.length;
  expect(view()).toMatchObject({ x: 560, y: 180, distance: 200, azimuth: -2.5, pitch: 1.3 });
  now = 9000;
  view();
  expect(changed.mock.calls.length).toBe(calls);
});

test('the camera knows whether anything has moved the map since it flew where it was sent', () => {
  const camera = open({ x: 400, distance: 500 });
  expect(camera.isMoved()).toBe(false);
  // Nothing is on its way that this could end.
  camera.stop();
  expect(camera.isMoved()).toBe(false);

  for (const move of [
    () => camera.grab([500, 400], [520, 400]),
    () => camera.turn(0.1, 0),
    () => camera.flyBy({ closer: 1.2 }),
    () => camera.flyHome(),
  ]) {
    move();
    expect(camera.isMoved(), `${move}`).toBe(true);
    camera.fly({ x: 400, distance: 500 });
    expect(camera.isMoved()).toBe(false);
  }

  motion = 'no-preference';
  camera.fly({ x: 600 });
  now = 300;
  camera.stop();
  expect(camera.isMoved()).toBe(true);
});

test('a finger or the mouse button on the map ends a flight where it is', () => {
  const { flyHome, stop, view } = open(onPlain);
  motion = 'no-preference';
  flyHome();
  now = 100;
  const there = view();
  stop();
  now = 5000;
  expect(view()).toEqual(there);
});

test('the point looked at lies on the ground when close, and at one height when far away', () => {
  const at = (distance: number) => open({ ...onPlain, distance }).view().height;
  expect(at(300)).toBeCloseTo(500 * metre, 1);
  expect(at(1200)).toBe(starts.wide.view.height);
  expect(at(800)).toBeCloseTo((500 * metre + starts.wide.view.height) / 2, 1);
});

/** The place looked at stands high and to the left, as above a card that comes from below. */
const shifted = { ...onPlain, right: -180, down: -230 };

test('a flight can shift the picture on the screen, and moves the shift with everything else', () => {
  const { changed, fly, view } = open(onPlain);
  const { x, y } = placeOfTarget(view());
  expect([x, y]).toEqual([expect.closeTo(500), expect.closeTo(400)]);
  motion = 'no-preference';
  fly({ right: -180, down: -230 }, 400);
  expect(changed).toHaveBeenCalledTimes(1);
  let last = view();
  for (now = 50; now < 400; now += 50) {
    const next = view();
    expect(next.right).toBeLessThan(last.right);
    expect(next.down).toBeLessThan(last.down);
    expect(next.right / next.down).toBeCloseTo(180 / 230);
    last = next;
  }
  now = 400;
  const { x: across, y: down } = placeOfTarget(view());
  expect([across, down]).toEqual([expect.closeTo(320), expect.closeTo(170)]);
});

test('the flight home takes the shift away', () => {
  const { flyHome, view } = open(shifted);
  expect(view()).toMatchObject({ right: -180, down: -230 });
  flyHome();
  expect(view()).toEqual(starts.wide.view);
});

test('with a shift the ground stays under the pointer, also while it zooms and turns', () => {
  // The place looked at is then the one under the pointer, wherever the picture was shifted to.
  const { grab, view } = open(shifted);
  const before = view();
  grab([320, 170], [380, 140]);
  let at = placeIn(view(), before);
  expect(Math.hypot(at.x - 380, at.y - 140), 'after a drag').toBeLessThan(2);

  const next = view();
  const { x, y } = placeOfTarget(next);
  grab([x, y], [x, y], { closer: 1.5, turn: 0.4 });
  at = placeIn(view(), next);
  expect(Math.hypot(at.x - x, at.y - y), 'after a zoom with a turn').toBeLessThan(2);

  // Beside that place as exactly as without a shift.
  const [plain, moved] = [open(onPlain), open(shifted)];
  plain.grab([560, 370], [420, 460], { closer: 1.3, turn: 0.2 });
  moved.grab([560 - 180, 370 - 230], [420 - 180, 460 - 230], { closer: 1.3, turn: 0.2 });
  for (const part of ['x', 'y', 'distance', 'azimuth', 'pitch'] as const) {
    expect(moved.view()[part], part).toBeCloseTo(plain.view()[part]);
  }
});

/** Fails unless the visitor sees the place looked at, which always lies in the valley. */
function expectTargetOnCanvas(view: View, { width, height }: typeof wideCanvas) {
  const { x, y } = placeOfTarget(view);
  // The edge itself counts, with a little room for the inexact numbers of the matrix.
  const isInside = (at: number, end: number) => at > -0.01 && at < end + 0.01;
  expect(isInside(x, width) && isInside(y, height), `${Math.round(x)}, ${Math.round(y)} on the canvas`).toBe(true);
  expect(surface.closestInside(view.x, view.y)).toEqual([view.x, view.y]);
}

test('no drag brings the valley out of the picture, however far the picture is shifted', () => {
  for (const [right, down] of [[-180, -230], [480, 390], [-5000, 5000], [5000, -5000]] as const) {
    for (const [dx, dy] of [[-10_000, 0], [10_000, 0], [0, -8000], [0, 8000]] as const) {
      const { grab, view } = open({ ...onPlain, right, down });
      expectTargetOnCanvas(view(), wideCanvas);
      for (let step = 0; step < 20; step++) grab([500, 400], [500 + dx / 20, 400 + dy / 20]);
      expectTargetOnCanvas(view(), wideCanvas);
    }
  }
});

test('the shift is held on the canvas when the window gets smaller', () => {
  const { grab, resizeTo, view } = open({ ...onPlain, right: 450, down: 350 });
  expect(placeOfTarget(view())).toMatchObject({ x: expect.closeTo(950), y: expect.closeTo(750) });
  const small = { width: 700, height: 500 };
  resizeTo(small);
  expectTargetOnCanvas(view(), small);
  // Fingers find the ground where it is now seen.
  const before = view();
  const { x, y } = placeOfTarget(before);
  grab([x, y], [x, y], { closer: 1.5 });
  const after = placeIn(view(), before);
  expect(Math.hypot(after.x - x, after.y - y)).toBeLessThan(2);
});

/** The visitor gets no farther away than this by hand, as a multiple of the distance that shows the whole valley. */
const farthest = 1.35;

test('a flight that asks for more ends exactly at the farthest distance, and never passes it', () => {
  for (const goal of [{ distance: 1e6 }, { ...shifted, distance: starts.wide.view.distance * 1.4 }]) {
    motion = 'reduce';
    const { fly, view } = open(onPlain);
    motion = 'no-preference';
    const end = farthest * starts.wide.view.distance;
    const begin = now;
    fly(goal, 1000);
    for (; now < begin + 1000; now += 50) expect(view().distance).toBeLessThanOrEqual(end + 1e-6);
    expect(view().distance).toBeCloseTo(end);
  }
});

test('no step and no hand gets beyond the farthest distance', () => {
  const end = farthest * starts.wide.view.distance;
  const ways: ((camera: ReturnType<typeof open>) => void)[] = [
    ({ flyBy }) => flyBy({ closer: 1 / 1.5 }),
    ({ grab }) => grab([500, 400], [500, 400], { closer: 1 / 1.1 }),
    ({ grab }) => grab([300, 500], [350, 450], { closer: 0.01, turn: 0.1 }),
  ];
  for (const goFarther of ways) {
    const camera = open(onPlain);
    for (let count = 0; count < 30; count++) {
      goFarther(camera);
      expect(camera.view().distance).toBeLessThanOrEqual(end + 1e-6);
    }
    expect(camera.view().distance).toBeCloseTo(end);
  }
});

test('no step and no hand comes so close that the map shows only bare ground', () => {
  for (const comeCloser of [{ closer: 1.6 }, { closer: 100 }]) {
    const { flyBy, grab, view } = open(onPlain);
    for (let count = 0; count < 30; count++) flyBy(comeCloser);
    expect(view().distance).toBeGreaterThan(50);
    for (let count = 0; count < 30; count++) grab([300, 500], [300, 500], comeCloser);
    expect(view().distance).toBeGreaterThan(50);
  }
});

/** Beyond what the hand reaches, as after a flight to many places. */
function openFar() {
  const camera = open(onPlain);
  camera.fly({ distance: 1.6 * starts.wide.view.distance }, 0, farthestForAll);
  return { ...camera, before: camera.view() };
}

test('a flight to many places goes as far as they need, up to twice as far as the whole valley', () => {
  const whole = starts.wide.view.distance;
  for (const [needed, end] of [[1.6, 1.6], [2.5, 2]] as const) {
    const { fly, view, viewOf } = open(onPlain);
    expect(viewOf({ distance: needed * whole }, farthestForAll).distance).toBeCloseTo(end * whole);
    motion = 'no-preference';
    const begin = now;
    fly({ distance: needed * whole }, 1000, farthestForAll);
    now = begin + 2000;
    expect(view().distance).toBeCloseTo(end * whole);
    motion = 'reduce';
  }
});

test('from beyond its limit the hand moves, turns and tilts the map at the same distance', () => {
  const steps: ((camera: ReturnType<typeof open>) => void)[] = [
    ({ grab }) => grab([500, 400], [440, 430]),
    ({ turn }) => turn(0.3, 0),
    ({ turn }) => turn(0, 0.1),
    ({ flyBy }) => flyBy({ move: [60, 0] }),
    ({ flyBy }) => flyBy({ turn: 0.3 }),
    ({ flyBy }) => flyBy({ tilt: 0.1 }),
  ];
  for (const step of steps) {
    const { before, ...camera } = openFar();
    step(camera);
    expect(camera.view()).not.toEqual(before);
    expect(camera.view().distance).toBeCloseTo(before.distance);
  }
});

test('from beyond its limit the hand comes closer and not farther, and then the limit holds again', () => {
  const zooms: ((camera: ReturnType<typeof open>, closer: number) => void)[] = [
    ({ flyBy }, closer) => flyBy({ closer }),
    // Beside the middle, where the map could slide away under the fingers.
    ({ grab }, closer) => grab([300, 500], [300, 500], { closer }),
  ];
  for (const zoom of zooms) {
    const { before, ...camera } = openFar();
    zoom(camera, 1 / 1.5);
    expect(camera.view()).toEqual(before);
    zoom(camera, 1.1);
    expect(camera.view().distance).toBeCloseTo(before.distance / 1.1);
    zoom(camera, 1.25);
    for (let count = 0; count < 5; count++) zoom(camera, 1 / 1.5);
    expect(camera.view().distance).toBeCloseTo(farthest * starts.wide.view.distance);
  }
});

test('a step during a flight beyond the limit of the hand ends as far away as the flight', () => {
  const { fly, flyBy, view } = open(onPlain);
  motion = 'no-preference';
  const distance = 1.6 * starts.wide.view.distance;
  fly({ distance }, 1000, farthestForAll);
  now += 100;
  view();
  flyBy({ turn: 0.3 });
  now += 1000;
  expect(view().distance).toBeCloseTo(distance);
});

test('a view beyond the limit of the hand shows as much on the other screen', () => {
  for (const wanted of ['small', 'wide'] as const) {
    const { crossTo, view } = openFar();
    crossTo('small');
    view();
    crossTo(wanted);
    expect(view().distance).toBeCloseTo(1.6 * starts[wanted].view.distance);
  }
});

const valleyFile = readFileSync(new URL('../../public/data/heights.bin', import.meta.url));
const valleyHeights = await readHeights(new Response(valleyFile));
const valley = createSurface(valleyHeights, buildGround(valleyHeights, 1).walls);

const screens = {
  wide: { size: { width: 1440, height: 900 }, start: starts.wide },
  upright: { size: { width: 390, height: 780 }, start: starts.small },
};

/** A map of the real valley, with clouds whose top `cloudTop` gives in metres. */
function openValley(screen: keyof typeof screens, cloudTop?: () => number | undefined) {
  const { size, start } = screens[screen];
  const lens = startLens(start.picture, size.width, size.height);
  const camera = createCamera({
    surface: valley,
    cloudTop:
      cloudTop &&
      (() => {
        const top = cloudTop();
        return top === undefined ? undefined : top * metre;
      }),
    home: () => start.view,
    lens: () => lens,
    size: () => size,
    changed: () => {},
  });
  return {
    ...camera,
    view: () => camera.viewAt(now),
    matrixOf: (view: View) => matrixOf(view, lens, size.width, size.height),
  };
}

type Triple = [number, number, number];

const cross = ([a, b, c]: Triple, [d, e, f]: Triple): Triple => [b * f - c * e, c * d - a * f, a * e - b * d];

/** The heights of the four points that the matrix puts into the corners of the canvas, at the nearest depth it shows. */
function nearCornerHeights(matrix: Float32Array) {
  const row = (at: number) => [0, 1, 2, 3].map((column) => matrix[column * 4 + at]!);
  const [across, up, depth, away] = [row(0), row(1), row(2), row(3)];
  return [-1, 1].flatMap((right) =>
    [-1, 1].map((top) => {
      // A corner lies on three planes, each with `a * x + b * height + c * y + d = 0`.
      const planes = [
        across.map((value, i) => value - right * away[i]!),
        up.map((value, i) => value - top * away[i]!),
        depth.map((value, i) => value + away[i]!),
      ];
      const [first, second, third] = planes.map(([a, b, c]) => [a, b, c] as Triple) as [Triple, Triple, Triple];
      const minors = [cross(second, third), cross(third, first), cross(first, second)];
      const determinant = first.reduce((sum, value, i) => sum + value * minors[0]![i]!, 0);
      return -planes.reduce((sum, plane, i) => sum + plane[3]! * minors[i]![1], 0) / determinant;
    }),
  );
}

/** Aosta, and places all over the valley. */
const places = [{ x: 456.1, y: 310.8 }];
for (let x = 30; x < mapSize.width; x += 110) {
  for (let y = 30; y < mapSize.height; y += 110) if (valley.height(x, y)) places.push({ x, y });
}

/** How high the eye and the lowest near corner get at their lowest, over all places, turns, tilts and distances. */
function lowestViews(cloudTop?: number) {
  const lowest = { eye: Infinity, corner: Infinity };
  for (const screen of ['wide', 'upright'] as const) {
    const { fly, view, matrixOf } = openValley(screen, cloudTop === undefined ? undefined : () => cloudTop);
    // A distance of 0 asks for the smallest, and the last for the farthest.
    for (const distance of [0, 150, 300, 600, 900, 1e6]) {
      for (const place of places) {
        for (let azimuth = 0; azimuth < 6; azimuth += 1) {
          for (const pitch of [0, 0.6, 1, 1.5]) {
            fly({ ...place, azimuth, pitch, distance });
            const seen = view();
            lowest.eye = Math.min(lowest.eye, placeOnWay(seen).height);
            lowest.corner = Math.min(lowest.corner, ...nearCornerHeights(matrixOf(seen)));
          }
        }
      }
    }
  }
  return lowest;
}

test('the eye and the near edge of the picture stay above the clouds, however close and flat the view', { timeout: 60_000 }, () => {
  for (const top of [300, 1500, 2700, 4000, 4800]) {
    const lowest = lowestViews(top);
    expect(lowest.eye - top * metre, `the eye over clouds up to ${top} m`).toBeGreaterThanOrEqual(19);
    expect(lowest.corner - top * metre, `the near edge over clouds up to ${top} m`).toBeGreaterThan(0);
  }
  // The same views go under the higher clouds where the camera does not know of them.
  const without = lowestViews();
  expect(without.eye).toBeLessThan(2700 * metre);
  expect(without.corner).toBeLessThan(2700 * metre);
});

test('a rising cloud top lifts the eye without a jump', () => {
  for (const pitch of [0, 0.6, 1, 1.5]) {
    for (let azimuth = 0; azimuth < 6; azimuth += 0.5) {
      let top = 300;
      const { fly, view } = openValley('wide', () => top);
      fly({ ...places[0]!, azimuth, pitch, distance: 0 });
      let eye = placeOnWay(view());
      let longest = 0;
      // Two seconds of frames, in which the top eases towards 4,800 m with a time constant of 120 ms.
      for (let frame = 0; frame < 120; frame++) {
        top += (4800 - top) * (1 - Math.exp(-1000 / 60 / 120));
        now += 1000 / 60;
        const next = placeOnWay(view());
        longest = Math.max(longest, Math.hypot(next.x - eye.x, next.y - eye.y, next.height - eye.height));
        eye = next;
      }
      const from = `tilt ${pitch}, turn ${azimuth}`;
      expect(eye.height - top * metre, from).toBeGreaterThanOrEqual(19);
      expect(longest, from).toBeLessThanOrEqual(11);
    }
  }
});

test('over clouds the view looks at their top close by, unless the ground is higher, and from afar as without them', () => {
  // Over Aosta, whose ground lies between the two cloud tops.
  const viewFrom = (distance: number, top?: number) => {
    const { fly, view } = openValley('wide', () => top);
    fly({ ...places[0]!, azimuth: 1, pitch: 1, distance });
    return view();
  };
  const level = 4000 * metre;
  for (const distance of [0, 500]) {
    expect(viewFrom(distance, 4000)).toEqual({ ...viewFrom(distance), height: expect.closeTo(level) });
    expect(viewFrom(distance, 300)).toEqual(viewFrom(distance));
  }
  expect(viewFrom(800, 4000).height).toBeCloseTo((starts.wide.view.height + level) / 2);
  expect(viewFrom(1100, 4000)).toEqual(viewFrom(1100));

  // One camera that rests with a flat tilt while clouds come and go.
  let top: number | undefined;
  const { fly, view } = openValley('wide', () => top);
  const asked = { ...places[0]!, azimuth: 1, pitch: 0.3, distance: 100 };
  fly(asked);
  const before = view();
  top = 4800;
  expect(view()).toMatchObject(asked);
  // Clouds under the ground, and then none.
  for (top of [300, undefined]) expect(view(), `clouds up to ${top} m`).toEqual(before);
});
