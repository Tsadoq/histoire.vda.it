import { test, type Page } from '@playwright/test';
import { languages } from '../../src/languages';
import { mapSize } from '../../src/map/ground';
import { metre } from '../../src/map/view';
import en from '../../src/texts/en.json' with { type: 'json' };
import fr from '../../src/texts/fr.json' with { type: 'json' };
import it from '../../src/texts/it.json' with { type: 'json' };
import { address, canvasOf, expect, expectMap, measure, patience, photograph, pixelsOf, withoutNames, withoutTransitions } from './map';
import { heights, openMapAlone, settle, spotsOf, type KeptWindow } from './map-alone';

test.describe.configure({ timeout: 3 * patience });
// The camera then takes its new place at once.
test.use({ contextOptions: { reducedMotion: 'reduce' }, hasTouch: true, actionTimeout: patience });

const texts = it.names.map;

type Point = [x: number, y: number];

/** What the map gives WebGL for each frame: the matrix from map units to the screen. */
interface Frames {
  matrices: number[][];
  withPicture: boolean;
}

/** Opens the map and follows its camera. Until `showPicture` the frames stay empty and cost no time. */
async function openMap(page: Page) {
  await withoutTransitions(page);
  await withoutNames(page);
  await page.addInitScript(() => {
    const frames: Frames = { matrices: [], withPicture: false };
    Object.assign(window, { frames });
    const { uniformMatrix4fv, drawElements } = WebGL2RenderingContext.prototype;
    WebGL2RenderingContext.prototype.uniformMatrix4fv = function (at, transpose, matrix, ...rest) {
      frames.matrices.push([...matrix]);
      uniformMatrix4fv.call(this, at, transpose, matrix, ...rest);
    };
    WebGL2RenderingContext.prototype.drawElements = function (...args) {
      if (frames.withPicture) drawElements.apply(this, args);
    };
  });
  await page.goto(address);
  await expectMap(page);
}

/** Every different matrix that the map has drawn with, once it draws no further ones. */
const matricesOf = (page: Page) =>
  page.evaluate(async () => {
    const { matrices } = (window as unknown as { frames: Frames }).frames;
    // A flight can begin with a frame or two that look like the one before.
    for (let count = -1, still = 0; still < 4; ) {
      await new Promise(requestAnimationFrame);
      still = matrices.length === count ? still + 1 : 0;
      count = matrices.length;
    }
    return matrices.filter((matrix, i) => String(matrix) !== String(matrices[i - 1]));
  });

const dot = (a: number[], b: number[]) => a.reduce((sum, value, i) => sum + value * b[i]!, 0);
const cross = ([a, b, c]: number[], [d, e, f]: number[]) => [b! * f! - c! * e!, c! * d! - a! * f!, a! * e! - b! * d!];

/** The reverse of `matrixOf` in `src/map/view.ts`. */
function cameraFrom(matrix: number[], size: { width: number; height: number }) {
  const row = (r: number) => [0, 1, 2].map((column) => matrix[column * 4 + r]!);
  const [across, up, depth, forward] = [row(0), row(1), row(2), row(3)] as [number[], number[], number[], number[]];
  const back = forward.map((value) => -value);

  // The nearest that is drawn lies at 0.08 of the distance.
  const slope = dot(depth, back);
  const distance = (matrix[14]! + slope * matrix[15]!) / (slope - 1) / 0.08;

  // The camera stands where the planes through the middle of the picture and through the lens meet.
  const [ofAcross, ofUp, ofForward] = [cross(up, forward), cross(forward, across), cross(across, up)];
  const eye = [0, 1, 2].map(
    (axis) =>
      -(matrix[12]! * ofAcross[axis]! + matrix[13]! * ofUp[axis]! + matrix[15]! * ofForward[axis]!) / dot(across, ofAcross),
  );
  const target = eye.map((value, axis) => value - distance * back[axis]!);

  return {
    x: target[0]!,
    y: target[2]!,
    distance,
    azimuth: Math.atan2(back[0]!, back[2]!),
    pitch: Math.asin(back[1]!),
    target,
    /** Where a point of the map stands on the screen, in pixels from the corner of the canvas. */
    place([east, high, south]: number[]): Point {
      const at = (r: number) => dot(row(r), [east!, high!, south!]) + matrix[12 + r]!;
      return [((at(0) / at(3) + 1) / 2) * size.width, ((1 - at(1) / at(3)) / 2) * size.height];
    },
    /** The point of the map under a place on the screen, as high as the point looked at. */
    under([x, y]: Point) {
      const [u, v] = [(2 * x) / size.width - 1, 1 - (2 * y) / size.height];
      const ray = cross(
        across.map((value, axis) => value - u * forward[axis]!),
        up.map((value, axis) => value - v * forward[axis]!),
      );
      const length = (target[1]! - eye[1]!) / ray[1]!;
      return eye.map((value, axis) => value + length * ray[axis]!);
    },
  };
}
type Camera = ReturnType<typeof cameraFrom>;

const sizeOf = (page: Page) =>
  canvasOf(page).evaluate(({ clientWidth: width, clientHeight: height }) => ({ width, height }));

async function cameraOf(page: Page) {
  return cameraFrom((await matricesOf(page)).at(-1)!, await sizeOf(page));
}

/** A photo of what the camera sees, with what can be told from it, and the camera at that moment. */
async function showPicture(page: Page) {
  const show = (withPicture: boolean) =>
    page.evaluate((on) => {
      (window as unknown as { frames: Frames }).frames.withPicture = on;
    }, withPicture);
  await cameraOf(page);
  await show(true);
  // A new size makes the map draw, also where the camera cannot go any farther.
  const { width, height } = page.viewportSize()!;
  await page.setViewportSize({ width, height: height - 1 });
  await expect.poll(async () => (await sizeOf(page)).height).toBeLessThan(height);
  const camera = await cameraOf(page);
  const photo = await photograph(page, 'canvas.map');
  await show(false);
  await page.setViewportSize({ width, height });
  return { ...(await measure(photo)), photo, camera };
}

/** So close that nothing below reaches an edge of the valley, also on a narrow screen. */
async function comeClose(page: Page) {
  await canvasOf(page).focus();
  for (let presses = 0; presses < 12 && (await cameraOf(page)).distance > 500; presses++) await page.keyboard.press('+');
  expect((await cameraOf(page)).distance).toBeLessThanOrEqual(500);
}

type Part = 'place' | 'distance' | 'azimuth' | 'pitch';

/** Fails unless exactly these parts of the camera changed. */
function expectChange(before: Camera, after: Camera, parts: Part[]) {
  const changed: Record<Part, boolean> = {
    place: Math.hypot(after.x - before.x, after.y - before.y) > 0.1,
    distance: Math.abs(after.distance / before.distance - 1) > 0.001,
    azimuth: Math.abs(after.azimuth - before.azimuth) > 0.001,
    pitch: Math.abs(after.pitch - before.pitch) > 0.001,
  };
  expect(Object.keys(changed).filter((part) => changed[part as Part])).toEqual(parts);
}

/** Fails unless the ground went with the pointer, within a quarter of the way. */
function expectDragged(before: Camera, after: Camera, [dx, dy]: Point) {
  const [x, y] = before.place(before.target);
  const [from, to] = [before.under([x - dx / 2, y - dy / 2]), before.under([x + dx / 2, y + dy / 2])];
  const [east, south] = [from[0]! - to[0]!, from[2]! - to[2]!];
  const miss = Math.hypot(after.x - before.x - east, after.y - before.y - south);
  expect(miss / Math.hypot(east, south)).toBeLessThan(0.25);
}

/** A place on the map, in pixels from its middle, for the mouse and the fingers. */
async function middleOf(page: Page) {
  const { x, y, width, height } = (await canvasOf(page).boundingBox())!;
  return (dx = 0, dy = 0): Point => [x + width / 2 + dx, y + height / 2 + dy];
}

async function drag(page: Page, from: Point, to: Point, { button = 'left' as 'left' | 'middle' | 'right', steps = 6 } = {}) {
  await page.mouse.move(...from);
  await page.mouse.down({ button });
  await page.mouse.move(...to, { steps });
  await page.mouse.up({ button });
}

/** Fingers on the map: touches of the browser in Chromium; WebKit offers tests none, so there the events are made up. */
async function fingersOn(page: Page, browserName: string) {
  let now: (Point | undefined)[] = [];
  let set: (points: (Point | undefined)[], cancelled?: boolean) => Promise<unknown>;

  if (browserName === 'chromium') {
    const session = await page.context().newCDPSession(page);
    set = async (points, cancelled) => {
      const touches = (of: typeof now) => of.flatMap((point, id) => (point ? [{ x: point[0], y: point[1], id }] : []));
      const send = (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', touchPoints: ReturnType<typeof touches>) =>
        session.send('Input.dispatchTouchEvent', { type, touchPoints });
      const left = touches(points);
      const lifted = touches(now).filter(({ id }) => !points[id]);
      if (cancelled) await send('touchCancel', []);
      // Chromium wants the fingers that go, or none when all of them do.
      else if (lifted.length) await send('touchEnd', left.length ? lifted : []);
      if (left.length) await send(left.length > touches(now).length ? 'touchStart' : 'touchMove', left);
      now = points;
    };
  } else {
    set = async (points, cancelled) => {
      const events = Array.from({ length: Math.max(points.length, now.length) }, (_, id) => {
        const [before, after] = [now[id], points[id]];
        const type = !before ? 'pointerdown' : after ? 'pointermove' : cancelled ? 'pointercancel' : 'pointerup';
        return { type, id, at: after ?? before };
      }).filter(({ at }) => at);
      await canvasOf(page).evaluate((canvas, events) => {
        const time = performance.now();
        for (const { type, id, at } of events) {
          const [clientX, clientY] = at!;
          const up = type === 'pointerup' || type === 'pointercancel';
          const event = new PointerEvent(type, {
            pointerId: 100 + id,
            pointerType: 'touch',
            isPrimary: id === 0,
            button: type === 'pointermove' ? -1 : 0,
            buttons: up ? 0 : 1,
            clientX,
            clientY,
            bubbles: true,
            cancelable: true,
          });
          // As the browsers do it for fingers that move at once.
          Object.defineProperty(event, 'timeStamp', { value: time });
          canvas.dispatchEvent(event);
        }
      }, events);
      now = points;
    };
  }

  const fingers = {
    /** One after the other, as fingers land; those that are down already stay. */
    async down(...points: Point[]) {
      for (let count = now.length + 1; count <= points.length; count++) await set(points.slice(0, count));
    },
    async move(...points: (Point | undefined)[]) {
      const from = now;
      const steps = 10;
      for (let step = 1; step <= steps; step++) {
        await set(
          points.map((to, id) => {
            const start = from[id];
            return to && start && ([0, 1].map((axis) => start[axis]! + ((to[axis]! - start[axis]!) * step) / steps) as Point);
          }),
        );
      }
    },
    up: () => set([]),
    /** As when the system takes the touch over, for example for a call that comes in. */
    cancel: () => set([], true),
  };
  return fingers;
}

test('two fingers that move apart, together or around each other zoom and turn, and never tilt', async ({ page, browserName }) => {
  await openMap(page);
  const at = await middleOf(page);
  const fingers = await fingersOn(page, browserName);
  let before = await cameraOf(page);
  const gesture = async (from: [Point, Point], ...ways: [Point, Point][]) => {
    before = await cameraOf(page);
    await fingers.down(...from);
    for (const way of ways) await fingers.move(...way);
    await fingers.up();
    const after = await cameraOf(page);
    expect(after.pitch).toBeCloseTo(before.pitch, 4);
    return { closer: before.distance / after.distance, turned: after.azimuth - before.azimuth };
  };

  // From 80 to 200 pixels: 2.5 times as large, less what the fingers did before it was clear.
  const apart = await gesture([at(-40), at(40)], [at(-100), at(100)]);
  expect(apart.closer).toBeGreaterThan(1.7);
  expect(apart.closer).toBeLessThan(2.7);
  expect(Math.abs(apart.turned)).toBeLessThan(0.02);

  const together = await gesture([at(-100), at(100)], [at(-40), at(40)]);
  expect(together.closer).toBeLessThan(1 / 1.7);

  // One above the other, where each finger moves as it does for a tilt.
  expect((await gesture([at(0, -40), at(0, 40)], [at(0, -100), at(0, 100)])).closer).toBeGreaterThan(1.7);
  expect((await gesture([at(0, -100), at(0, 40)], [at(0, -40), at(0, 40)])).closer).toBeLessThan(0.75);

  // Both may slip a little before they part, and both together may also move the map aside.
  expect((await gesture([at(-40), at(40)], [at(-40, 4), at(40, 4)], [at(-100, 4), at(100, 4)])).closer).toBeGreaterThan(1.7);
  await gesture([at(-70), at(10)], [at(-10), at(70)]);
  expectDragged(before, await cameraOf(page), [60, 0]);

  // The thumb seldom rests quite still: here it goes 1, 5 and 15 pixels with the other finger.
  for (const drift of [1, 5, 15]) {
    const [thumb, near, far] = [at(-20, 60), at(20, -30), at(60, -130)];
    expect((await gesture([thumb, near], [at(-20, 60 - drift), far])).closer, `${drift} apart`).toBeGreaterThan(1.4);
    expect((await gesture([thumb, far], [at(-20, 60 + drift), near])).closer, `${drift} together`).toBeLessThan(1 / 1.4);
  }

  // The ground between the fingers stays there, also away from the middle of the map.
  const corner = await canvasOf(page).evaluate((canvas) => canvas.getBoundingClientRect().toJSON() as { left: number; top: number });
  const held = at(90, 120);
  await gesture([at(60, 120), at(120, 120)], [at(20, 120), at(160, 120)]);
  const [x, y] = (await cameraOf(page)).place(before.under([held[0] - corner.left, held[1] - corner.top]));
  // More than 100 pixels if the map zoomed towards its middle.
  expect(Math.hypot(x - held[0] + corner.left, y - held[1] + corner.top)).toBeLessThan(30);

  // The ground turns with the fingers, here clockwise.
  const [cos, sin] = [80 * Math.cos(0.6), 80 * Math.sin(0.6)];
  const around = await gesture([at(-80), at(80)], [at(-cos, -sin), at(cos, sin)]);
  expect(around.turned).toBeGreaterThan(0.35);
  expect(around.turned).toBeLessThan(0.65);

  // Once it zooms, the same fingers do not begin to tilt.
  const both = await gesture([at(-40, 40), at(40, 40)], [at(-80, 40), at(80, 40)], [at(-80, -60), at(80, -60)]);
  expect(both.closer).toBeGreaterThan(1.4);

  // A third one, such as the ball of the thumb, does not disturb them.
  await fingers.down(at(-40, 40), at(40, 40));
  await fingers.move(at(-60, 40), at(60, 40));
  before = await cameraOf(page);
  await fingers.down(at(-60, 40), at(60, 40), at(100, -40));
  await fingers.move(at(-60, 40), at(60, 40), at(20, -80));
  expectChange(before, await cameraOf(page), []);
  await fingers.move(at(-90, 40), at(90, 40), at(20, -80));
  expect((await cameraOf(page)).distance).toBeLessThan(before.distance * 0.8);
  await fingers.up();
});

test('two fingers that slide up or down together tilt, and do nothing else', async ({ page, browserName }) => {
  await openMap(page);
  const at = await middleOf(page);
  const fingers = await fingersOn(page, browserName);
  const start = await cameraOf(page);

  // No hand keeps the fingers at the same distance and level.
  await fingers.down(at(-40, 40), at(40, 50));
  await fingers.move(at(-44, -40), at(43, -28));
  const flatter = await cameraOf(page);
  expectChange(start, flatter, ['pitch']);
  expect(start.pitch - flatter.pitch).toBeGreaterThan(0.15);
  // Once they tilt, the same fingers do not begin to zoom.
  await fingers.move(at(-100, -40), at(100, -28));
  await fingers.up();
  expectChange(flatter, await cameraOf(page), []);

  // The first finger may have moved the map before the second one lands.
  await fingers.down(at(-110, -40));
  await fingers.move(at(-40, -40));
  const moved = await cameraOf(page);
  await fingers.down(at(-40, -40), at(40, -40));
  await fingers.move(at(-40, 40), at(40, 40));
  await fingers.up();
  const steeper = await cameraOf(page);
  expectChange(moved, steeper, ['pitch']);
  expect(steeper.pitch).toBeGreaterThan(moved.pitch + 0.15);
});

test('two fingers tilt also when one of them starts late or both are quick', async ({ page, browserName }) => {
  await openMap(page);
  const at = await middleOf(page);
  const fingers = await fingersOn(page, browserName);
  const expectTilt = async (from: [Point, Point], ...ways: [Point, Point][]) => {
    const before = await cameraOf(page);
    await fingers.down(...from);
    for (const way of ways) await fingers.move(...way);
    await fingers.up();
    const after = await cameraOf(page);
    expectChange(before, after, ['pitch']);
    expect(Math.abs(after.pitch - before.pitch)).toBeGreaterThan(0.15);
  };

  await expectTilt([at(-40, 40), at(40, 40)], [at(-40, 20), at(40, 40)], [at(-40, -60), at(40, -40)]);
  // Thumb and forefinger of one hand stand aslant.
  await expectTilt([at(-40, 0), at(40, -60)], [at(-40, 0), at(40, -48)], [at(-40, 68), at(40, 20)]);
  // 30 pixels from one event to the next.
  await expectTilt([at(-40, 150), at(40, 150)], [at(-40, -150), at(40, -150)]);
});

test('one finger moves the map, also after a gesture of two', async ({ page, browserName }) => {
  await openMap(page);
  // Otherwise the browser takes the fingers for its own scrolling and zooming.
  await expect(canvasOf(page)).toHaveCSS('touch-action', 'none');
  await comeClose(page);
  const at = await middleOf(page);
  const fingers = await fingersOn(page, browserName);

  const expectMove = async () => {
    const before = await cameraOf(page);
    await fingers.down(at(50, 30));
    await fingers.move(at(-50, -10));
    await fingers.up();
    const after = await cameraOf(page);
    expectChange(before, after, ['place']);
    expectDragged(before, after, [-100, -40]);
  };
  await expectMove();

  // The finger that stays goes on from where it is.
  await fingers.down(at(-60), at(60));
  await fingers.move(at(-90), at(90));
  await fingers.move(undefined, at(90));
  const before = await cameraOf(page);
  await fingers.move(undefined, at(40, 20));
  const after = await cameraOf(page);
  expectChange(before, after, ['place']);
  expectDragged(before, after, [-50, 20]);
  await fingers.up();

  await fingers.down(at(-60), at(60));
  await fingers.cancel();
  await expectMove();
});

test('the mouse moves, zooms, turns and tilts the map, each on its own', async ({ page }) => {
  await openMap(page);
  await comeClose(page);
  const at = await middleOf(page);
  const { left, top } = await canvasOf(page).evaluate((canvas) => canvas.getBoundingClientRect());
  const change = async (parts: Part[], act: () => Promise<unknown>) => {
    const before = await cameraOf(page);
    await act();
    const after = await cameraOf(page);
    expectChange(before, after, parts);
    return [before, after] as const;
  };

  await change([], async () => {
    await page.mouse.move(...at(-100, -50));
    await page.mouse.move(...at(100, 50), { steps: 4 });
  });
  await change([], () => drag(page, at(60, 30), at(-60, -20), { button: 'middle' }));

  const move = async () => {
    expectDragged(...(await change(['place'], () => drag(page, at(60, 30), at(-60, -20)))), [-120, -50]);
  };
  await move();

  // To the right the camera goes to the west and turns to the east, and up it comes down.
  const [straight, turned] = await change(['azimuth', 'pitch'], () => drag(page, at(-60, 30), at(60, -30), { button: 'right' }));
  expect(turned.azimuth - straight.azimuth).toBeLessThan(-0.3);
  expect(turned.pitch).toBeLessThan(straight.pitch - 0.1);

  // From another side the ground still goes with the pointer.
  await move();

  await change(['azimuth', 'pitch'], async () => {
    await page.keyboard.down('Control');
    await drag(page, at(60, -30), at(-60, 30));
    await page.keyboard.up('Control');
  });
  // A menu would open over the map at the end of a drag with the right button.
  expect(await canvasOf(page).evaluate((canvas) => canvas.dispatchEvent(new MouseEvent('contextmenu', { cancelable: true })))).toBe(false);

  // Nothing is left of the drags.
  await change([], () => page.mouse.move(...at(120, -70), { steps: 3 }));

  const [far, near] = await change(['place', 'distance'], () => page.mouse.wheel(0, -400));
  expect(far.distance / near.distance).toBeGreaterThan(1.2);
  const pointer: Point = [at(120, -70)[0] - left, at(120, -70)[1] - top];
  const [x, y] = near.place(far.under(pointer));
  // 100 pixels if the map zoomed towards its middle; some are left for the heights of the ground.
  expect(Math.hypot(x - pointer[0], y - pointer[1])).toBeLessThan(50);

  const [, back] = await change(['place', 'distance'], () => page.mouse.wheel(0, 300));
  expect(back.distance).toBeGreaterThan(near.distance * 1.1);

  // Browsers report a pinch on a trackpad as a wheel with Ctrl, in steps far smaller than those of a wheel.
  await page.keyboard.down('Control');
  const [before, pinched] = await change(['place', 'distance'], () => page.mouse.wheel(0, -40));
  await page.keyboard.up('Control');
  expect(before.distance / pinched.distance).toBeGreaterThan(1.2);

  // One notch of a real wheel with Ctrl.
  await page.keyboard.down('Control');
  const [start, notch] = await change(['place', 'distance'], () => page.mouse.wheel(0, 120));
  await page.keyboard.up('Control');
  expect(notch.distance / start.distance).toBeGreaterThan(1.1);
  expect(notch.distance / start.distance).toBeLessThan(1.4);
  // Otherwise the browser makes the page larger or smaller too.
  expect(await canvasOf(page).evaluate((canvas) => canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: 10, cancelable: true })))).toBe(false);
});

test('the keyboard alone moves, zooms, turns and tilts the map', async ({ page }) => {
  await openMap(page);
  const map = page.getByRole('application', { name: texts.label, exact: true });
  const focused = () => map.evaluate((element) => element === document.activeElement);
  for (let presses = 0; presses < 20 && !(await focused()); presses++) await page.keyboard.press('Tab');
  await expect(map).toBeFocused();

  // The ring at the left edge: red, and a white line that parts it from the map.
  const { x, y, height } = (await canvasOf(page).boundingBox())!;
  const edge = await page.screenshot({ clip: { x, y: Math.round(y + height / 2), width: 5, height: 1 }, scale: 'css' });
  const { data } = await pixelsOf(`data:image/png;base64,${edge.toString('base64')}`);
  expect([...data]).toEqual([...Array(3).fill([200, 16, 46]), ...Array(2).fill([255, 255, 255])].flat());

  const press = async (keys: string, parts: Part[]) => {
    const before = await cameraOf(page);
    await page.keyboard.press(keys);
    const after = await cameraOf(page);
    expectChange(before, after, parts);
    const difference = (part: 'x' | 'y' | 'distance' | 'azimuth' | 'pitch') => after[part] - before[part];
    return difference;
  };

  expect((await press('ArrowRight', ['place']))('x')).toBeGreaterThan(5);
  expect((await press('ArrowLeft', ['place']))('x')).toBeLessThan(-5);
  expect((await press('ArrowUp', ['place']))('y')).toBeLessThan(-5);
  expect((await press('ArrowDown', ['place']))('y')).toBeGreaterThan(5);

  expect((await press('+', ['distance']))('distance')).toBeLessThan(-50);
  expect((await press('-', ['distance']))('distance')).toBeGreaterThan(50);
  // Plus without Shift, on the many keyboards where it shares a key with the equals sign.
  expect((await press('=', ['distance']))('distance')).toBeLessThan(-50);

  const right = (await press('Shift+ArrowRight', ['azimuth']))('azimuth');
  expect(right).toBeLessThan(-0.05);
  expect((await press('Shift+ArrowLeft', ['azimuth']))('azimuth')).toBeCloseTo(-right, 3);
  const flatter = (await press('Shift+ArrowUp', ['pitch']))('pitch');
  expect(flatter).toBeLessThan(-0.02);
  expect((await press('Shift+ArrowDown', ['pitch']))('pitch')).toBeCloseTo(-flatter, 3);

  // These belong to the browser, which makes the page larger and smaller with them, or goes back.
  const prevented = await map.evaluate((element) =>
    ['+', '-', 'ArrowLeft'].flatMap((key) =>
      ['ctrlKey', 'metaKey', 'altKey'].map(
        (held) => !element.dispatchEvent(new KeyboardEvent('keydown', { key, [held]: true, bubbles: true, cancelable: true })),
      ),
    ),
  );
  expect(prevented).not.toContain(true);
  await press('Tab', []);
});

test('the valley stays in sight however far the map is moved, zoomed, turned and tilted', async ({ page }) => {
  await openMap(page);
  const at = await middleOf(page);
  const { width, height } = page.viewportSize()!;
  await canvasOf(page).focus();
  const pressOften = (keys: string) =>
    test.step(`${keys}, 20 times`, async () => {
      for (let i = 0; i < 20; i++) await page.keyboard.press(keys);
    });
  const expectValley = async (share: number) => {
    const { filled } = await showPicture(page);
    expect(filled).toBeGreaterThan(share);
  };
  /** Ten screens wide or high, in strokes that stay on the map. */
  const dragFar = async (right: number, down: number) => {
    const [dx, dy] = [(right * width) / 3, (down * height) / 4];
    for (let stroke = 0; stroke < 15; stroke++) await drag(page, at(-dx, -dy), at(dx, dy), { steps: 2 });
  };

  await pressOften('-');
  await expectValley(0.07); // 0.097 or more
  // To a corner of the map and then close, where the smallest part of the valley is in sight.
  for (const [right, down] of [[1, 1], [-1, 1], [-1, -1], [1, -1]] as const) {
    await dragFar(right, down);
    await expectValley(0.02); // 0.074 or more
    await pressOften('+');
    await dragFar(right, down);
    await expectValley(0.1); // 0.32 or more
    await pressOften('-');
  }

  await pressOften('Shift+ArrowUp');
  const { pitch: flattest } = await cameraOf(page);
  expect(flattest).toBeGreaterThan(0.05);
  await expectValley(0.03);
  await pressOften('Shift+ArrowDown');
  const { pitch: steepest } = await cameraOf(page);
  expect(steepest).toBeGreaterThan(flattest + 0.5);
  expect(steepest).toBeLessThanOrEqual(Math.PI / 2);
  await expectValley(0.03);
});

test('a drag goes on when the browser refuses to capture the pointer', async ({ page }) => {
  await page.addInitScript(() => {
    Element.prototype.setPointerCapture = () => {
      throw new DOMException('No active pointer with the given id is found.', 'NotFoundError');
    };
  });
  await openMap(page);
  await comeClose(page);
  const at = await middleOf(page);
  const before = await cameraOf(page);
  await drag(page, at(60, 30), at(-60, -20));
  const after = await cameraOf(page);
  expectChange(before, after, ['place']);
  expectDragged(before, after, [-120, -50]);
  // The button is up.
  await page.mouse.move(...at(100, 100), { steps: 3 });
  expectChange(after, await cameraOf(page), []);
});

test('a drag goes on outside the map', async ({ page }) => {
  await openMap(page);
  await comeClose(page);
  const at = await middleOf(page);
  const before = await cameraOf(page);
  const foot = page.viewportSize()!.height - 2;
  const [x, y] = at(0, 100);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, foot, { steps: 5 });
  // Along the foot, which is not part of the map.
  await page.mouse.move(x - 160, foot, { steps: 5 });
  expect(await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('main'), [x - 160, foot] as const)).toBe(false);
  await page.mouse.up();
  const after = await cameraOf(page);
  expectDragged(before, after, [-160, foot - y]);
  await page.mouse.move(x, y, { steps: 3 });
  expectChange(after, await cameraOf(page), []);
});

test('the buttons bring the map closer, farther and back to the whole valley', async ({ page }) => {
  await openMap(page);
  const button = (name: string) => page.getByRole('main').getByRole('button', { name, exact: true });
  const start = await cameraOf(page);

  await button(texts.closer).click();
  const near = await cameraOf(page);
  expectChange(start, near, ['distance']);
  expect(near.distance).toBeLessThan(start.distance * 0.8);

  await button(texts.farther).click();
  expect((await cameraOf(page)).distance).toBeGreaterThan(near.distance * 1.2);

  await button(texts.closer).click();
  const at = await middleOf(page);
  await drag(page, at(60, 30), at(-60, -20));
  await drag(page, at(-60, 30), at(60, -30), { button: 'right' });
  expectChange(start, await cameraOf(page), ['place', 'distance', 'azimuth', 'pitch']);
  await button(texts.wholeValley).click();
  expectChange(start, await cameraOf(page), []);

  for (const name of [texts.closer, texts.farther, texts.wholeValley]) {
    const { width, height } = (await button(name).boundingBox())!;
    expect(Math.min(width, height), name).toBeGreaterThanOrEqual(44);
  }
});

/** Points of the ground all along the border of the region, as the map has them: east, high, south. */
function borderOfValley() {
  const { columns, rows, metres } = heights;
  const pointAt = (column: number, row: number) => [
    (column / (columns - 1)) * mapSize.width,
    metres[row * columns + column]! * metre,
    (row / (rows - 1)) * mapSize.height,
  ];
  const isInside = (column: number, row: number) => metres[row * columns + column]! > 0;
  const every = (step: number, end: number) => Array.from({ length: Math.ceil(end / step) }, (_, at) => at * step);
  const ends = (cells: [column: number, row: number][]) => {
    const inside = cells.filter((cell) => isInside(...cell));
    // Not the outermost cells, which the coarser ground of phones cuts off.
    return inside.length > 20 ? [inside.at(4)!, inside.at(-5)!] : [];
  };
  return [
    ...every(10, columns).flatMap((column) => ends(every(1, rows).map((row) => [column, row]))),
    ...every(10, rows).flatMap((row) => ends(every(1, columns).map((column) => [column, row]))),
  ].map((cell) => pointAt(...cell));
}

test('from as far away as the map goes, the whole valley is in the picture', async ({ page }) => {
  await openMap(page);
  const button = (name: string) => page.getByRole('main').getByRole('button', { name, exact: true });
  const start = await cameraOf(page);
  let farthest = start;
  for (let clicks = 0, before = 0; clicks < 20 && farthest.distance > before * 1.0001; clicks++) {
    before = farthest.distance;
    await button(texts.farther).click();
    farthest = await cameraOf(page);
  }
  expect(farthest.distance / start.distance).toBeCloseTo(1.35, 2);
  expectChange(start, farthest, ['distance']);
  await page.mouse.move(...(await middleOf(page))(40, 30));
  await page.mouse.wheel(0, 400);
  expectChange(farthest, await cameraOf(page), []);

  const { photo, camera } = await showPicture(page);
  const { data, width, height } = await pixelsOf(photo);
  /** The blue behind the map shows where nothing is drawn. */
  const isDrawn = (x: number, y: number) => {
    const [r, g, b] = data.subarray((y * width + x) * 3);
    return x >= 0 && y >= 0 && x < width && y < height && !(r! < 40 && g! < 40 && b! > 215);
  };
  const around = [-2, -1, 0, 1, 2];
  const missing = borderOfValley().filter((point) => {
    const [x, y] = camera.place(point).map(Math.floor) as Point;
    return !around.some((right) => around.some((down) => isDrawn(x + right, y + down)));
  });
  expect(missing.map((point) => point.map(Math.round)), 'points of the border that are not in the picture').toEqual([]);

  await button(texts.wholeValley).click();
  expectChange(start, await cameraOf(page), []);
});

test('names all over the valley show beside a card on a tablet, and "whole valley" brings back the start view', async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 820 });
  await openMapAlone(page);
  const size = await sizeOf(page);
  const camera = async () => {
    await settle(page);
    return cameraFrom(await page.evaluate(() => (window as unknown as KeptWindow).kept.matrix), size);
  };
  const start = await camera();

  const places = [{ x: 60, y: 330 }, { x: 940, y: 330 }];
  const part = { left: 0, top: 72, right: 684, bottom: size.height };
  await page.evaluate(
    ([places, part]) => (window as unknown as KeptWindow).kept.map.flyToAll(places, part),
    [places, part] as const,
  );
  const far = await camera();
  expect(far.distance / start.distance).toBeGreaterThan(1.4);
  for (const [x] of await spotsOf(page, places)) {
    expect(x).toBeGreaterThan(part.left + 20);
    expect(x).toBeLessThan(part.right - 20);
  }

  await canvasOf(page).focus();
  await page.keyboard.press('-');
  expectChange(far, await camera(), []);
  await page.mouse.move(300, 400);
  const wheel = canvasOf(page).evaluate(
    (canvas) => new Promise<void>((resolve) => canvas.addEventListener('wheel', () => resolve(), { once: true })),
  );
  await page.mouse.wheel(0, 300);
  await wheel;
  expectChange(far, await camera(), []);

  await page.evaluate(() => (window as unknown as KeptWindow).kept.map.flyHome());
  expectChange(start, await camera(), []);
});

test('the buttons lie on the map in low windows too', async ({ page }) => {
  await openMap(page);
  // A page at 400 %, phones on their side, and the lowest windows around the change to a column.
  for (const [width, height] of [[320, 256], [427, 240], [568, 232], [667, 300], [320, 340], [320, 360]] as const) {
    await page.setViewportSize({ width, height });
    await expect.poll(async () => (await sizeOf(page)).width).toBe(width);
    const map = (await canvasOf(page).boundingBox())!;
    for (const name of [texts.closer, texts.farther, texts.wholeValley]) {
      const button = page.getByRole('button', { name, exact: true });
      const box = (await button.boundingBox())!;
      expect(box.y, `${name} at ${width}x${height}`).toBeGreaterThanOrEqual(map.y);
      expect(box.y + box.height, `${name} at ${width}x${height}`).toBeLessThanOrEqual(map.y + map.height);
      // Nothing lies over it.
      await button.click({ trial: true });
    }
  }
});

for (const language of languages) {
  test(`the map and its buttons have their names in ${language}, and are left out where there is no map`, async ({ page, context }) => {
    const { label, closer, farther, wholeValley, notAvailable } = { it, fr, en }[language].names.map;
    const controls = (on: Page) => [
      on.getByRole('application', { name: label, exact: true }),
      ...[closer, farther, wholeValley].map((name) => on.getByRole('button', { name, exact: true })),
    ];
    await page.goto(address.replace('it', language));
    for (const control of controls(page)) await expect(control).toBeInViewport({ ratio: 1 });

    const without = await context.newPage();
    await without.addInitScript(() => {
      HTMLCanvasElement.prototype.getContext = () => null;
    });
    await without.goto(address.replace('it', language));
    await expect(without.getByText(notAvailable, { exact: true })).toBeVisible();
    for (const control of controls(without)) await expect(control).toHaveCount(0);
  });
}

test('the camera flies, stops for a drag, and jumps for visitors who want less motion', async ({ page }) => {
  await openMap(page);
  const closer = page.getByRole('button', { name: texts.closer, exact: true });
  const start = await matricesOf(page);
  await closer.click();
  expect((await matricesOf(page)).length - start.length).toBe(1);

  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const before = (await matricesOf(page)).length;
  await closer.click();
  expect((await matricesOf(page)).length - before).toBeGreaterThan(2);

  const home = cameraFrom(start.at(-1)!, await sizeOf(page));
  const at = await middleOf(page);
  await page.getByRole('button', { name: texts.wholeValley, exact: true }).click();
  await drag(page, at(60, 30), at(-60, -20));
  const after = await cameraOf(page);
  expect(Math.hypot(after.x - home.x, after.y - home.y)).toBeGreaterThan(5);

  // In one go, so that a slow machine shows no frame in between.
  await closer.evaluate((button: HTMLElement) => {
    button.click();
    const canvas = document.querySelector('canvas.map')!;
    const { left, top } = canvas.getBoundingClientRect();
    for (const type of ['pointerdown', 'pointerup']) {
      canvas.dispatchEvent(new PointerEvent(type, { pointerId: 100, clientX: left + 200, clientY: top + 200, bubbles: true }));
    }
  });
  expectChange(after, await cameraOf(page), []);
});

test('quick presses add up, and a key that is held does not run ahead', async ({ page }) => {
  await openMap(page);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const zoomed = async (repeat: boolean) => {
    const before = await cameraOf(page);
    await canvasOf(page).evaluate((canvas, repeat) => {
      for (let i = 0; i < 3; i++) canvas.dispatchEvent(new KeyboardEvent('keydown', { key: '+', repeat: repeat && i > 0, cancelable: true }));
    }, repeat);
    return before.distance / (await cameraOf(page)).distance;
  };
  expect(await zoomed(false)).toBeCloseTo(1.6 ** 3, 1);
  // All three come before the next frame, so each counts from the same view.
  expect(await zoomed(true)).toBeCloseTo(1.6, 1);
});

test('the river gets narrower when the map comes close', async ({ page, context }) => {
  const redOf = async (on: Page) => {
    await openMap(on);
    await comeClose(on);
    return (await showPicture(on)).red;
  };
  const narrow = await redOf(page);

  const other = await context.newPage();
  // Keeps the width that the river has from afar.
  await other.addInitScript(() => {
    const { uniform1f } = WebGL2RenderingContext.prototype;
    const first = new Map<WebGLUniformLocation | null, number>();
    WebGL2RenderingContext.prototype.uniform1f = function (at, value) {
      if (!first.has(at)) first.set(at, value);
      uniform1f.call(this, at, first.get(at)!);
    };
  });
  const wide = await redOf(other);

  expect(narrow).toBeGreaterThan(0.0005);
  expect(narrow / wide).toBeLessThan(0.6); // 0.24 to 0.28
});

test('the map keeps its view and stays sharp when the window or the density of the screen changes', async ({ page }) => {
  await openMap(page);
  const { width, height } = page.viewportSize()!;
  const resize = async (width: number, height: number) => {
    await page.setViewportSize({ width, height });
    await expect.poll(async () => (await sizeOf(page)).width).toBe(width);
  };

  // While nobody has moved it, small and wide screens have each their own view of the whole valley.
  const start = await cameraOf(page);
  await resize(width > 860 ? 800 : 1200, height);
  expectChange(start, await cameraOf(page), ['distance', 'pitch']);
  await resize(width, height);
  expectChange(start, await cameraOf(page), []);

  const at = await middleOf(page);
  await drag(page, at(60, 30), at(-60, -20));
  await canvasOf(page).focus();
  await page.keyboard.press('+');
  const before = await cameraOf(page);
  await resize(width - 20, height - 80);
  expectChange(before, await cameraOf(page), []);

  // As when the window goes to another screen; the size of the canvas in CSS pixels stays.
  await page.evaluate(() => Object.defineProperty(window, 'devicePixelRatio', { value: 2, configurable: true }));
  await page.keyboard.press('ArrowRight');
  await matricesOf(page);
  const { drawn, shown } = await canvasOf(page).evaluate((canvas: HTMLCanvasElement) => ({
    drawn: [canvas.width, canvas.height],
    shown: [canvas.clientWidth, canvas.clientHeight],
  }));
  expect(drawn).toEqual(shown.map((length) => length * 2));
});
