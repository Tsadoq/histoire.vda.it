import type { Camera, Point, Step } from './camera';

/** Radians for each pixel of a drag. */
const turnSpeed = -0.006;
const tiltSpeed = 0.005;
/** How many times closer one press brings the map. */
export const zoomStep = 1.6;
/** Pixels that two fingers move together before it is clear what they do. */
const together = 10;
/** The same for a pinch, as the change of the way between the fingers plus that of its length: 4 pixels of each finger. */
const against = 16;

type Pair = readonly [Point, Point];

function between([a, b]: Pair) {
  const [right, down] = [b[0] - a[0], b[1] - a[1]];
  return {
    middle: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as const,
    way: [right, down] as const,
    length: Math.max(1, Math.hypot(right, down)),
    angle: Math.atan2(down, right),
  };
}

function pinch(camera: Camera, before: Pair, after: Pair) {
  const [from, to] = [between(before), between(after)];
  camera.grab(from.middle, to.middle, { closer: to.length / from.length, turn: to.angle - from.angle });
}

/** Tells what two fingers do from where they landed and where they are; nothing while it is not clear. */
function gestureOf(landed: Pair, at: Pair): 'pinch' | 'tilt' | undefined {
  const [from, to] = [between(landed), between(at)];
  const [right, down] = [to.middle[0] - from.middle[0], to.middle[1] - from.middle[1]];
  const shared = Math.hypot(right, down);
  const apart = Math.hypot(to.way[0] - from.way[0], to.way[1] - from.way[1]);
  // The thumb of a pinch often goes a little with the other finger, and one finger of a tilt often starts late.
  if (shared >= together && shared > apart) return Math.abs(down) > Math.abs(right) ? 'tilt' : 'pinch';
  // A late finger hardly changes the distance between the two, a pinch does.
  return apart + Math.abs(to.length - from.length) - shared >= against ? 'pinch' : undefined;
}

function listenToPointers(canvas: HTMLCanvasElement, camera: Camera) {
  /** The mouse button or the fingers that are down: at most two, with where they landed and where they are. */
  const down = new Map<number, { landed: Point; at: Point }>();
  let gesture: 'move' | 'turn' | 'pinch' | 'tilt' | undefined;
  let lastMoved = 0;

  const placeOf = ({ clientX, clientY }: MouseEvent): Point => {
    const { left, top } = canvas.getBoundingClientRect();
    return [clientX - left, clientY - top];
  };

  canvas.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 && event.button !== 2) return;
    if (down.size === 2 && !down.has(event.pointerId)) return;
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {
      // The window hears the pointer too, only not everywhere outside the page.
    }
    camera.stop();
    const at = placeOf(event);
    down.set(event.pointerId, { landed: at, at });
    gesture = event.button === 2 || event.ctrlKey ? 'turn' : 'move';
    if (down.size === 2) {
      gesture = undefined;
      for (const finger of down.values()) finger.landed = finger.at;
    }
  });

  addEventListener('pointermove', (event) => {
    const finger = down.get(event.pointerId);
    if (!finger) return;
    const other = [...down.values()].find((one) => one !== finger);
    // Two fingers that move at once come as two events of the same time, so only a later one finds both in place.
    if (other && !gesture && event.timeStamp !== lastMoved) {
      gesture = gestureOf([finger.landed, other.landed], [finger.at, other.at]);
    }
    lastMoved = event.timeStamp;
    const before = finger.at;
    const after = placeOf(event);
    finger.at = after;

    if (!other) {
      if (gesture === 'turn') camera.turn((after[0] - before[0]) * turnSpeed, (after[1] - before[1]) * tiltSpeed);
      else camera.grab(before, after);
    } else if (gesture === 'tilt') {
      // Each of the two fingers does half of it.
      camera.turn(0, ((after[1] - before[1]) / 2) * tiltSpeed);
    } else if (gesture === 'pinch') {
      pinch(camera, [before, other.at], [after, other.at]);
    }
  });

  const lift = ({ pointerId }: PointerEvent) => {
    if (down.delete(pointerId)) gesture = 'move';
  };
  addEventListener('pointerup', lift);
  addEventListener('pointercancel', lift);

  canvas.addEventListener('contextmenu', (event) => event.preventDefault());

  canvas.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      const at = placeOf(event);
      // Browsers report a pinch on a trackpad as a wheel with Ctrl, in much smaller steps than those of a real wheel.
      const way = event.ctrlKey ? Math.max(-25, Math.min(25, event.deltaY)) * 0.01 : event.deltaY * 0.0014;
      camera.grab(at, at, { closer: Math.exp(-way) });
    },
    { passive: false },
  );
}

const arrows: Partial<Record<string, Point>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

function stepOf({ key, shiftKey }: KeyboardEvent): Step | undefined {
  const arrow = arrows[key];
  if (arrow) return shiftKey ? { turn: arrow[0] * -0.2, tilt: arrow[1] * 0.1 } : { move: [arrow[0] * 60, arrow[1] * 60] };
  // On many keyboards plus is on the key of the equals sign.
  if (key === '+' || key === '=') return { closer: zoomStep };
  if (key === '-') return { closer: 1 / zoomStep };
  return undefined;
}

function listenToKeys(canvas: HTMLCanvasElement, camera: Camera) {
  canvas.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const step = stepOf(event);
    if (!step) return;
    event.preventDefault();
    // A held key goes on from what is seen, or the map would run ahead of the eye.
    if (event.repeat) camera.stop();
    camera.flyBy(step);
  });
}

/** Lets pointers, wheel and keys on the canvas move the camera. */
export function listen(canvas: HTMLCanvasElement, camera: Camera) {
  listenToPointers(canvas, camera);
  listenToKeys(canvas, camera);
}
