import type { Surface } from './surface';
import { nearShare, type Lens, type View } from './view';

/** On the canvas, in CSS pixels. */
export type Point = readonly [x: number, y: number];

/** Where to fly; the height follows from the place. */
export type Goal = Partial<Omit<View, 'height'>>;

export interface Step {
  /** So many pixels to the right and down, measured on the ground. */
  move?: Point;
  /** As many times as close. */
  closer?: number;
  /** In radians; a negative tilt lays the view flatter. */
  turn?: number;
  tilt?: number;
}

export interface Camera {
  /** The view for a frame at this time, as `requestAnimationFrame` gives it. */
  viewAt(now: number): View;
  /** Ends a flight where it is. */
  stop(): void;
  /** Brings the ground under `from` to `to`, and can come closer and turn around it. */
  grab(from: Point, to: Point, change?: Pick<Step, 'closer' | 'turn'>): void;
  /** Turns and tilts around the place looked at. */
  turn(turn: number, tilt: number): void;
  /** Flies there in so many milliseconds, or is there at once for visitors who want less motion. */
  fly(goal: Goal, duration?: number): void;
  /** Counts from where a flight is going, so that quick steps add up. */
  flyBy(step: Step): void;
  flyHome(): void;
}

interface Setting {
  surface: Surface;
  /** The view of the whole valley; another one when the screen becomes small or wide. */
  home(): View;
  lens(): Lens;
  /** Called whenever there is something new to draw. */
  changed(): void;
}

const closest = 70;
const flattest = 0.28;
const steepest = 1.5;

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
const parts = ['x', 'y', 'height', 'distance', 'azimuth', 'pitch'] as const;
const isSame = (a: View, b: View) => parts.every((part) => a[part] === b[part]);

export function createCamera({ surface, home, lens, changed }: Setting): Camera {
  let start = home();
  let view = start;
  let flight: { from: View; to: View; begin: number; duration: number } | undefined;

  const limitDistance = (distance: number) => clamp(distance, closest, start.distance * 1.15);

  /** Keeps a view within its limits, on the ground of the valley. */
  const settle = (to: View): View => {
    const distance = limitDistance(to.distance);
    const [x, y] = surface.closestInside(to.x, to.y);
    // From afar the height stays, so that the picture does not go up and down while the map moves.
    const closeness = clamp((1100 - distance) / 600, 0, 1);
    const height = start.height + (surface.broadHeight(x, y) - start.height) * closeness;
    return { ...to, x, y, height, distance, pitch: clamp(to.pitch, flattest, steepest) };
  };

  /** Lifts the camera above the mountains on the farther half of its way to the place looked at. */
  const clear = (wanted: View): View => {
    const { x, y, height, distance, azimuth, pitch } = wanted;
    const reach = distance * Math.cos(pitch);
    let slope = Math.tan(pitch);
    for (let way = reach; way > reach / 2; way -= 2) {
      const ground = surface.height(x + Math.sin(azimuth) * way, y + Math.cos(azimuth) * way);
      // As much room as the picture leaves out before the camera.
      const room = (distance * nearShare * way) / reach;
      if (ground) slope = Math.max(slope, (ground + room - height) / way);
    }
    return { ...wanted, pitch: clamp(Math.atan(slope), pitch, steepest) };
  };

  /** A tilt goes on from what is seen, or nothing would happen while the camera is lifted. */
  const tilted = (from: View, tilt: number) => (tilt ? clear(from).pitch + tilt : from.pitch);

  const show = (next: View) => {
    if (isSame(next, view)) return;
    view = next;
    changed();
  };

  /** East and south from the place looked at to the ground so many pixels right of and below it. */
  const groundAt = ({ distance, azimuth, pitch }: View, [right, down]: Point): Point => {
    const unit = distance / Math.max(1, lens().focal);
    const [across, back] = [right * unit, (down * unit) / Math.max(0.35, Math.sin(pitch))];
    const [sin, cos] = [Math.sin(azimuth), Math.cos(azimuth)];
    return [across * cos + back * sin, back * cos - across * sin];
  };

  const fly = (goal: Goal, duration = 1100) => {
    const to = settle({ ...view, ...goal });
    flight = undefined;
    if (isSame(to, view) || matchMedia('(prefers-reduced-motion: reduce)').matches) return show(to);
    // The short way round.
    const azimuth = to.azimuth + Math.atan2(Math.sin(view.azimuth - to.azimuth), Math.cos(view.azimuth - to.azimuth));
    flight = { from: { ...view, azimuth }, to, begin: performance.now(), duration };
    changed();
  };

  return {
    viewAt(now) {
      const nextStart = home();
      if (nextStart !== start) {
        const scale = nextStart.distance / start.distance;
        const isMoved = !isSame(view, start);
        flight = undefined;
        start = nextStart;
        view = isMoved ? settle({ ...view, distance: view.distance * scale }) : start;
      }
      if (flight) {
        const { from, to, begin, duration } = flight;
        const time = clamp((now - begin) / duration, 0, 1);
        if (time === 1) {
          view = to;
          flight = undefined;
        } else {
          const done = 1 - (1 - time) ** 4;
          const mix = (part: keyof View) => from[part] + (to[part] - from[part]) * done;
          view = {
            x: mix('x'),
            y: mix('y'),
            height: mix('height'),
            distance: from.distance * (to.distance / from.distance) ** done,
            azimuth: mix('azimuth'),
            pitch: mix('pitch'),
          };
          changed();
        }
      }
      return clear(view);
    },

    stop() {
      flight = undefined;
    },

    grab(from, to, { closer = 1, turn = 0 } = {}) {
      flight = undefined;
      const { x: middleX, y: middleY } = lens();
      const old = clear(view);
      const next = { ...old, distance: limitDistance(old.distance / closer), azimuth: old.azimuth + turn };
      const [east, south] = groundAt(old, [from[0] - middleX, from[1] - middleY]);
      const [newEast, newSouth] = groundAt(next, [to[0] - middleX, to[1] - middleY]);
      show(settle({ ...next, pitch: view.pitch, x: old.x + east - newEast, y: old.y + south - newSouth }));
    },

    turn(turn, tilt) {
      flight = undefined;
      show(settle({ ...view, azimuth: view.azimuth + turn, pitch: tilted(view, tilt) }));
    },

    fly,

    flyBy({ move = [0, 0], closer = 1, turn = 0, tilt = 0 }) {
      const from = flight?.to ?? view;
      const [east, south] = groundAt(clear(from), move);
      fly(
        {
          x: from.x + east,
          y: from.y + south,
          distance: from.distance / closer,
          azimuth: from.azimuth + turn,
          pitch: tilted(from, tilt),
        },
        400,
      );
    },

    flyHome() {
      fly(start);
    },
  };
}
