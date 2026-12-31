import { expect, test } from 'vitest';
import { isSeen, nameAt, placeNames, project, sightOf, type ShownName } from '../../src/map/points';
import { metre, type Lens, type View } from '../../src/map/view';
import { surfaceOf } from './drawn-surface';

const [columns, rows] = [101, 66];
/** Of 1,000 m, with a wall of 4,000 m from west to east; the cells are 10 units wide and 9.946 high. */
const wallAt = 30;
const land = surfaceOf(Array.from({ length: rows }, (_, row) => (row === wallAt ? '4' : '1').repeat(columns)));
const wallY = (wallAt / (rows - 1)) * 646.505;
const ground = 1000 * metre;

const lens: Lens = { focal: 1000, x: 300, y: 200 };
const [width, height] = [700, 500];
const flat: View = { x: 500, y: wallY - 40, height: ground, distance: 200, azimuth: 0, pitch: 0.3, right: 0, down: 0 };

const name = (id: string, x: number, y: number): ShownName => ({ id, name: id, x, y, approximate: false, colour: '#000000' });
const placed = (...names: ShownName[]) => placeNames(names, undefined, land);
const only = (x: number, y: number) => placed(name('one', x, y))[0]!;
const look = (view: View, names = 1) => sightOf(view, lens, width, height, names);

test('names get the height of the ground, or of its closest edge, and the chosen one comes first', () => {
  const island = surfaceOf(['...', '.35', '.35']);
  const names = [name('inside', 500, 600), name('outside', 100, 600), name('beyond', 1500, 600)];
  const places = placeNames(names, undefined, island);
  expect(places.map(({ id }) => id)).toEqual(['inside', 'outside', 'beyond']);
  for (const [at, metres] of [3000, 3000, 5000].entries()) expect(places[at]!.height).toBeCloseTo(metres * metre, 3);
  const chosenOf = (chosen?: string) => placeNames(names, chosen, island).filter(({ isChosen }) => isChosen);
  expect(chosenOf()).toEqual([]);
  expect(chosenOf('another')).toEqual([]);
  expect(chosenOf('beyond').map(({ id }) => id)).toEqual(['beyond']);
  expect(placeNames(names, 'beyond', island).map(({ id }) => id)).toEqual(['beyond', 'inside', 'outside']);
});

test('a place with a height of its own stands there, one without on the ground', () => {
  const places = placed({ ...name('own', 500, 400), ownHeight: 2000 * metre }, name('bare', 500, 400));
  expect(places[0]!.height).toBeCloseTo(2000 * metre, 3);
  expect(places[1]!.height).toBeCloseTo(ground, 3);
});

test('related names come after the chosen one, and all others fade, also where no related one has a place', () => {
  const related = (id: string) => ({ ...name(id, 500, 400), isRelated: true });
  const others = [name('one', 100, 400), name('two', 200, 400)];
  const unrelated = others.map((other) => ({ ...other, isRelated: false }));
  const lookOf = (names: ShownName[], chosen?: string) =>
    placeNames(names, chosen, land).map(({ id, isFaded }) => [id, isFaded]);
  expect(lookOf([unrelated[0]!, related('a'), unrelated[1]!, related('b'), related('open')], 'open')).toEqual([
    ['open', false],
    ['a', false],
    ['b', false],
    ['one', true],
    ['two', true],
  ]);
  expect(lookOf(unrelated)).toEqual([['one', true], ['two', true]]);
  expect(lookOf(others, 'two')).toEqual([['two', false], ['one', false]]);
});

test('a place lands on the canvas where the camera sees it', () => {
  const sight = look({ ...flat, azimuth: 0.7 });
  const middle = project(only(flat.x, flat.y), sight)!;
  expect(middle[0]).toBeCloseTo(lens.x, 2);
  expect(middle[1]).toBeCloseTo(lens.y, 2);

  // From straight above, a unit on the ground is as many pixels wide as the focal length holds distances.
  const above = look({ ...flat, pitch: Math.PI / 2 });
  const beside = project(only(flat.x + 10, flat.y - 20), above)!;
  expect(beside[0]).toBeCloseTo(lens.x + 50, 1);
  expect(beside[1]).toBeCloseTo(lens.y - 100, 1);

  // Behind the camera, which stands about 191 units to the south.
  expect(project(only(flat.x, flat.y + 250), look(flat))).toBeUndefined();
});

test('a place whose point lies wholly outside the picture is not on the canvas', () => {
  const above = look({ ...flat, pitch: Math.PI / 2 });
  // Five pixels for each unit; the picture reaches 300 pixels to the west, 400 to the east, 200 north and 300 south.
  const at = (right: number, down: number) => project(only(flat.x + right / 5, flat.y + down / 5), above);
  const { radius } = above;
  for (const beyond of [radius - 1, radius + 1]) {
    const isThere = beyond < radius;
    expect(!!at(-300 - beyond, 0), 'left').toBe(isThere);
    expect(!!at(400 + beyond, 0), 'right').toBe(isThere);
    expect(!!at(0, -200 - beyond), 'top').toBe(isThere);
    expect(!!at(0, 300 + beyond), 'bottom').toBe(isThere);
  }
});

test('the eye stands where the matrix of the picture has it', () => {
  for (const azimuth of [0, 0.7, -2]) {
    const { matrix: m, eye } = look({ ...flat, azimuth });
    // There every direction ends: across, up and into the depth are all 0.
    for (const row of [0, 1, 3]) {
      expect(m[row]! * eye[0] + m[row + 4]! * eye[1] + m[row + 8]! * eye[2] + m[row + 12]!).toBeCloseTo(0, 2);
    }
  }
});

test('points grow when the map comes closer and when they are few, within limits', () => {
  const radius = (distance: number, names: number) => look({ ...flat, distance }, names).radius;
  expect(radius(1000, 2000)).toBeGreaterThan(radius(1500, 2000));
  expect(radius(1000, 60)).toBeGreaterThan(radius(1000, 2000));
  // From afar they stop shrinking while they can still be seen, and close by they do not cover the map.
  expect(radius(4000, 2000)).toBe(radius(5000, 2000));
  expect(radius(4000, 2000)).toBeGreaterThan(1.5);
  expect(radius(100, 1)).toBe(radius(100, 60));
  expect(radius(100, 1)).toBeLessThan(10);
  for (const distance of [100, 200, 4000]) {
    const { radius, chosenRadius } = look({ ...flat, distance });
    expect(chosenRadius).toBeGreaterThan(radius);
  }
});

test('a mountain hides what lies behind it from a low camera', () => {
  const behind = only(500, wallY - 40);
  // The top of the wall is at a height of 72 units, where the line to the camera passes at some 30.
  expect(isSeen(behind, look(flat), land)).toBe(false);
  expect(isSeen(behind, look({ ...flat, azimuth: Math.PI }), land)).toBe(true);
  expect(isSeen(behind, look({ ...flat, pitch: 1.4 }), land)).toBe(true);
  // Before the wall, and with the wall behind the camera.
  expect(isSeen(only(500, wallY + 40), look(flat), land)).toBe(true);
  expect(isSeen(behind, look({ ...flat, distance: 25 }), land)).toBe(true);
  // To the side, where the line crosses the wall aslant.
  expect(isSeen(behind, look({ ...flat, azimuth: 0.9 }), land)).toBe(false);
  // The top is 54 units above the ground and 40 away, which a camera sees over from 0.94 on.
  expect(isSeen(behind, look({ ...flat, pitch: 0.85 }), land)).toBe(false);
  expect(isSeen(behind, look({ ...flat, pitch: 1.03 }), land)).toBe(true);
  // On top of it.
  expect(isSeen(only(500, wallY), look(flat), land)).toBe(true);
  // A wall of 9,000 m, higher than any in the Alps, whose top is at 163 units, where the line passes at some 121.
  const higher = surfaceOf(Array.from({ length: rows }, (_, row) => (row === wallAt ? '9' : '1').repeat(columns)));
  expect(isSeen(behind, look({ ...flat, pitch: 1.2 }), higher)).toBe(false);
});

test('only a mountain on the way to the camera hides a place, not one beside it', () => {
  // A piece of the wall, from 500 to 560.
  const piece = `${'1'.repeat(50)}${'4'.repeat(7)}${'1'.repeat(columns - 57)}`;
  const land = surfaceOf(Array.from({ length: rows }, (_, row) => (row === wallAt ? piece : '1'.repeat(columns))));
  // Towards the camera the line goes 50 units to the side before it is at the wall.
  const seen = (x: number, azimuth: number) => isSeen(only(x, wallY - 40), look({ ...flat, x, azimuth }), land);
  expect(seen(470, 0.9)).toBe(false);
  expect(seen(530, -0.9)).toBe(true);
  expect(seen(440, 0)).toBe(true);
  expect(seen(530, 0)).toBe(false);
});

test('the ground right beside a point does not hide it', () => {
  // The slope of the wall begins at the foot, 9.9 units before the top.
  const foot = only(500, wallY - 9.9);
  const sight = look({ ...flat, y: foot.y, pitch: 0.6 });
  expect(isSeen(foot, { ...sight, free: 0.5 }, land)).toBe(false);
  expect(isSeen(foot, { ...sight, free: 25 }, land)).toBe(true);
  expect(look(flat).free).toBeLessThanOrEqual(12);
  const close = look({ ...flat, distance: 100 });
  expect(close.free).toBeGreaterThan((close.radius * 100) / lens.focal);
  expect(close.free).toBeLessThan(look(flat).free);
});

test('the closest name in reach is the one that counts', () => {
  const above: View = { ...flat, y: wallY + 60, pitch: 1.5 };
  const sight = look(above);
  const [first, second] = [name('first', 500, wallY + 60), name('second', 502, wallY + 60)];
  const places = placed(first, second);
  const [at, beside] = places.map((place) => project(place, sight)!) as [[number, number], [number, number]];
  const idAt = (point: [number, number], reach: number, of = places) => nameAt(point, reach, of, sight, land)?.id;

  expect(beside[0] - at[0]).toBeCloseTo(10, 0);
  expect(idAt(at, 14)).toBe('first');
  expect(idAt(beside, 14)).toBe('second');
  expect(idAt([at[0] - 13.9, at[1]], 14)).toBe('first');
  expect(idAt([at[0] - 14.1, at[1]], 14)).toBeUndefined();
  expect(idAt([at[0], at[1] + 13.9], 14)).toBe('first');
  expect(idAt([at[0], at[1] + 14.1], 14)).toBeUndefined();
  expect(idAt([at[0] - 25.9, at[1]], 26)).toBe('first');
  // Of two at the same place, the one given first.
  expect(idAt(at, 14, placed(name('one', 500, first.y), name('other', 500, first.y)))).toBe('one');
  expect(idAt(at, 14, placed())).toBeUndefined();
});

test('a press beside a related point is for that one, not for a faded one', () => {
  const sight = look({ ...flat, y: wallY + 60, pitch: 1.5 });
  // Three pixels beside it, and 25.
  const others = [name('beside', 500.6, wallY + 60), name('away', 505, wallY + 60)];
  const unrelated = others.map((other) => ({ ...other, isRelated: false }));
  const related = name('related', 500, wallY + 60);
  const [x, y] = project(only(500, wallY + 60), sight)!;
  const idAt = (right: number, ...names: ShownName[]) => nameAt([x + right, y], 14, placed(...names), sight, land)?.id;

  expect(idAt(4, ...unrelated, { ...related, isRelated: true })).toBe('related');
  expect(idAt(25, ...unrelated, { ...related, isRelated: true })).toBe('away');
  // Otherwise none is faded, and the closest one counts.
  expect(idAt(4, ...others, related)).toBe('beside');
});

test('a hidden name leaves its place to the next one that can be seen', () => {
  // A picture that also holds the top of the wall.
  const sight = sightOf(flat, { ...lens, y: 900 }, width, 1400, 1);
  const hidden = name('hidden', 500, wallY - 40);
  const at = project(only(hidden.x, hidden.y), sight)!;
  // On top of the wall, in the direction of the hidden one.
  const [, eyeUp, eyeSouth] = sight.eye;
  const places = placed(hidden, name('seen', 501, wallY));
  const seen = project(places[1]!, sight)!;
  expect(eyeUp).toBeGreaterThan(0);
  expect(eyeSouth).toBeGreaterThan(wallY);
  const reach = Math.hypot(seen[0] - at[0], seen[1] - at[1]) + 1;
  expect(nameAt(at, reach, places, sight, land)?.id).toBe('seen');
  expect(nameAt(at, 2, places, sight, land)).toBeUndefined();

  // A related name shows before the wall, and so can be pressed.
  expect(nameAt(at, 2, placed({ ...hidden, isRelated: true }), sight, land)?.id).toBe('hidden');
});
