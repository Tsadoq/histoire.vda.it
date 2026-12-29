import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createCamera, type Goal } from '../../src/map/camera';
import { buildGround } from '../../src/map/ground';
import { createSurface } from '../../src/map/surface';
import { matrixOf, metre, starts, type View } from '../../src/map/view';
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

function open(goal?: Goal) {
  let home = starts.wide.view;
  const changed = vi.fn();
  const camera = createCamera({ surface, home: () => home, lens: () => lens, changed });
  if (goal) camera.fly(goal);
  changed.mockClear();
  return {
    ...camera,
    changed,
    view: () => camera.viewAt(now),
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

/** Where the place looked at in one view stands on the screen in another, 1000 by 800 pixels large. */
function placeIn(view: View, { x, y, height }: View) {
  return onScreen(matrixOf(view, lens, 1000, 800), 1000, 800, [x, height, y]);
}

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
