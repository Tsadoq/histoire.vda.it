import { expect, test } from 'vitest';
import { createPace } from '../../src/clouds/pace';

/** What can be drawn, from the best look to the least work. */
const steps = [
  { layers: 6, density: 2 },
  { layers: 4, density: 2 },
  { layers: 4, density: 1.5 },
  { layers: 1, density: 1.5 },
];

/** Always the same row of numbers from 0 to 1. */
const randomFrom = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

interface Device {
  /** The time to draw one frame at each step, in milliseconds, after so many seconds. */
  cost(step: number, seconds: number): number;
  /** From one refresh of the screen to the next, in milliseconds. */
  refresh?: number;
  /** Time added to a frame for other reasons, drawn or not. */
  other?(seconds: number): number;
  mayRest?(seconds: number): boolean;
  /** How many frames can wait for the screen before the next one has to wait. */
  queue?: number;
}

/** Runs the page on an invented device, which shows a frame at the first refresh after it is ready. */
function run({ cost, refresh = 1000 / 60, other = () => 0, mayRest = () => true, queue = 1 }: Device, seconds: number) {
  const pace = createPace();
  const changes: { at: number; step: number }[] = [];
  let [now, ready, step, rests, isResting, interrupted] = [0, 0, 0, 0, false, 0];
  let [restFrames, longestRest] = [0, 0];
  while (now < seconds * 1000) {
    const isFree = mayRest(now / 1000);
    const found = pace(now, isFree);
    const next = steps.findIndex(({ layers, density }) => layers === found.layers && density === found.density);
    if (next !== step) changes.push({ at: now / 1000, step: (step = next) });
    if (found.isResting && !isResting) rests++;
    if (found.isResting && !isFree) interrupted++;
    isResting = found.isResting;
    restFrames = isResting ? restFrames + 1 : 0;
    longestRest = Math.max(longestRest, restFrames);
    // Frames wait for the screen, so that 20 ms of work give 50 frames a second and not 30.
    ready = Math.max(ready, now) + (isResting ? 0.5 : cost(step, now / 1000));
    const from = Math.max(now + refresh, ready - queue * refresh) + other(now / 1000);
    now = Math.ceil(from / refresh - 1e-6) * refresh;
  }
  return { step, changes, rests, longestRest, interrupted };
}

test('steady 60 a second stays at the best look and never rests', () => {
  expect(run({ cost: () => 5 }, 600)).toMatchObject({ step: 0, changes: [], rests: 0 });
});

test('a frame every 24 ms is still fast enough, and one every 25 ms is not', () => {
  expect(run({ cost: () => 5, refresh: 24 }, 600)).toMatchObject({ changes: [], rests: 0 });
  expect(run({ cost: (step) => [25, 12, 8, 5][step]!, refresh: 1000 / 120 }, 60).step).toBe(1);
});

test('a screen of 120 Hz stays at the best look, also when drawing reaches only 60', () => {
  expect(run({ cost: () => 5, refresh: 1000 / 120 }, 600)).toMatchObject({ step: 0, changes: [], rests: 0 });
  expect(run({ cost: () => 15, refresh: 1000 / 120 }, 600)).toMatchObject({ step: 0, changes: [], rests: 0 });
});

test('steady 30 a second (Low Power Mode) changes nothing, and rests ten frames, less and less often', () => {
  const { changes, rests, longestRest } = run({ cost: () => 5, refresh: 1000 / 30 }, 600);
  expect(changes).toEqual([]);
  expect(rests).toBeGreaterThan(0);
  expect(rests).toBeLessThanOrEqual(10);
  expect(longestRest).toBe(10);
});

test('Low Power Mode on a phone that is slow as well ends at the first step that reaches 30', () => {
  expect(run({ cost: (step) => [90, 60, 30, 10][step]!, refresh: 1000 / 30 }, 60).step).toBe(2);
});

test.each([
  [[40, 15, 10, 5], 1],
  [[60, 40, 15, 5], 2],
  [[90, 60, 40, 15], 3],
  [[300, 200, 150, 120], 3],
])('drawing times of %j end at step %i, one step after the other', (costs, end) => {
  const { step, changes } = run({ cost: (step) => costs[step]! }, 120);
  expect(step).toBe(end);
  expect(changes.map(({ step }) => step)).toEqual([1, 2, 3].slice(0, end));
});

test('frames that come fast at first after each rest, as in Chromium, do not hide that drawing is slow', () => {
  expect(run({ cost: (step) => [28, 19, 10, 5][step]!, queue: 12 }, 30).step).toBe(1);
});

test('noisy times change nothing on a fast device, and end at the right step on a slow one', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const random = randomFrom(seed * 7919);
    // Every fifth frame comes up to 40 ms late.
    const other = () => (random() < 0.2 ? random() * 40 : 0);
    expect(run({ cost: () => 8, other }, 120).step).toBe(0);
    expect(run({ cost: (step) => [45, 32, 12, 5][step]!, other }, 60).step).toBe(2);
  }
});

test('one long pause, a hidden tab and a busy page change nothing', () => {
  for (let start = 0; start < 3; start += 0.05) {
    const pause = (length: number) => {
      let isOver = false;
      return (seconds: number) => (!isOver && seconds >= start && (isOver = true) ? length : 0);
    };
    expect(run({ cost: () => 8, other: pause(3000) }, 60)).toMatchObject({ changes: [], rests: 0 });
    expect(run({ cost: () => 8, other: pause(600_000) }, 700)).toMatchObject({ changes: [], rests: 0 });
    // Every frame is late for two seconds, whether it is drawn or not.
    const busy = (seconds: number) => (seconds >= start && seconds < start + 2 ? 50 : 0);
    expect(run({ cost: () => 8, other: busy }, 60).changes).toEqual([]);
  }
});

test('a slow phone is found soon after a slow start of the page', () => {
  const other = (seconds: number) => (seconds < 5 ? 50 : 0);
  const { step, changes } = run({ cost: (step) => [40, 15, 10, 5][step]!, other }, 60);
  expect(step).toBe(1);
  expect(changes[0]!.at).toBeLessThan(12);
});

test('a device that gets slow only after five minutes gets less work then', () => {
  const { changes } = run({ cost: (step, seconds) => [10, 7, 5, 4][step]! * (seconds < 300 ? 1 : 4) }, 600);
  expect(changes.map(({ step }) => step)).toEqual([1, 2]);
  expect(changes[0]!.at).toBeGreaterThan(300);
  expect(changes[1]!.at).toBeLessThan(310);
});

test('nothing rests while the visitor moves the map', () => {
  const device = { cost: () => 60, mayRest: (seconds: number) => seconds > 10 };
  expect(run(device, 10).rests).toBe(0);
  expect(run(device, 12.2)).toMatchObject({ rests: 1, changes: [] });
});

test('a drag that begins during a rest ends it at once, and the slow device is found all the same', () => {
  // A rest lasts about a sixth of a second, so some of these drags begin during one.
  for (let start = 0; start < 6; start += 0.05) {
    const mayRest = (seconds: number) => seconds < start || seconds >= start + 1;
    expect(run({ cost: (step) => [60, 40, 15, 5][step]!, mayRest }, 30)).toMatchObject({ step: 2, interrupted: 0 });
    // A rest that was broken off is no reason to draw less on a phone that saves power.
    expect(run({ cost: () => 5, refresh: 1000 / 30, mayRest }, 30)).toMatchObject({ changes: [], interrupted: 0 });
  }
});
