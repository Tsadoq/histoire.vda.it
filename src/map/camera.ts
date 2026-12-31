import type { Surface } from './surface';
import { nearShare, type Lens, type View } from './view';

/** On the canvas, in CSS pixels. */
export type Point = readonly [x: number, y: number];

/** Where to fly; the height follows from the place. What is left out stays, or goes on to where a flight is going. */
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
  /** The view at the end of a flight there. */
  viewOf(goal: Goal, most?: number): View;
  /** Ends a flight where it is. */
  stop(): void;
  /** Brings the ground under `from` to `to`, and can come closer and turn around it. */
  grab(from: Point, to: Point, change?: Pick<Step, 'closer' | 'turn'>): void;
  /** Turns and tilts around the place looked at. */
  turn(turn: number, tilt: number): void;
  /**
   * Flies there in so many milliseconds, or is there at once for visitors who want less motion. `most` is the farthest
   * it goes, as a multiple of the distance that shows the whole valley.
   */
  fly(goal: Goal, duration?: number, most?: number): void;
  /** Counts from where a flight is going, so that quick steps add up. */
  flyBy(step: Step): void;
  flyHome(): void;
  /** Whether anything but `fly` has moved the map since the last `fly`. */
  isMoved(): boolean;
}

interface Setting {
  surface: Surface;
  /** The flat top of the clouds as drawn in this frame, in map units; `undefined` where there are none. */
  cloudTop?(): number | undefined;
  /** The view of the whole valley; another one when the screen becomes small or wide. */
  home(): View;
  lens(): Lens;
  /** Of the canvas, in CSS pixels. */
  size(): { width: number; height: number };
  /** Called whenever there is something new to draw. */
  changed(): void;
}

const closest = 70;
/**
 * For the hand of the visitor and, unless asked otherwise, for a flight, as a multiple of the distance that shows the
 * whole valley.
 */
const farthest = 1.35;
/** For a flight to many places, for which a card can leave little room. */
export const farthestForAll = 2;
const flattest = 0.28;
const steepest = 1.5;

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
const parts = ['x', 'y', 'height', 'distance', 'azimuth', 'pitch', 'right', 'down'] as const;
const isSame = (a: View, b: View) => parts.every((part) => a[part] === b[part]);

export function createCamera({ surface, cloudTop, home, lens, size, changed }: Setting): Camera {
  let start = home();
  let view = start;
  let flight: { from: View; to: View; begin: number; duration: number } | undefined;
  let isMoved = false;

  /** A view that is farther away already may stay there. */
  const limitDistance = (distance: number, most = farthest) =>
    clamp(distance, closest, Math.max(start.distance * most, (flight?.to ?? view).distance));

  /** 1 close by, where the view follows what lies below it, and 0 from afar. */
  const closenessAt = (distance: number) => clamp((1100 - distance) / 600, 0, 1);

  /** Keeps a view within its limits, on the ground of the valley. */
  const settle = (to: View, most?: number): View => {
    const distance = limitDistance(to.distance, most);
    const [x, y] = surface.closestInside(to.x, to.y);
    // From afar the height stays, so that the picture does not go up and down while the map moves.
    const height = start.height + (surface.broadHeight(x, y) - start.height) * closenessAt(distance);
    return { ...to, x, y, height, distance, pitch: clamp(to.pitch, flattest, steepest) };
  };

  /** Over clouds that hide the ground the view goes by their top instead, so the camera cannot sink into them. */
  const overClouds = (wanted: View): View => {
    const top = cloudTop?.();
    if (top === undefined) return wanted;
    const level = start.height + (top - start.height) * closenessAt(wanted.distance);
    return { ...wanted, height: Math.max(wanted.height, level) };
  };

  /** Lifts the camera above the mountains on the farther half of its way to the place looked at. */
  const clear = (asked: View): View => {
    const wanted = overClouds(asked);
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

  /**
   * What a view shows. The place looked at stays on the canvas, also when that becomes smaller, and with it a piece of
   * the valley.
   */
  const seen = (wanted: View): View => {
    const { x, y } = lens();
    const { width, height } = size();
    return {
      ...clear(wanted),
      right: clamp(wanted.right, -x, width - x),
      down: clamp(wanted.down, -y, height - y),
    };
  };

  /** A tilt goes on from what is seen, or nothing would happen while the camera is lifted. */
  const tilted = (from: View, tilt: number) => (tilt ? clear(from).pitch + tilt : from.pitch);

  /** Goes over to the other start view when the screen has become small or wide; a flight cannot wait for the next frame. */
  const follow = () => {
    const nextStart = home();
    if (nextStart === start) return;
    const scale = nextStart.distance / start.distance;
    const isAway = !isSame(flight?.to ?? view, start);
    flight = undefined;
    start = nextStart;
    view = isAway ? settle({ ...view, distance: view.distance * scale }, farthestForAll) : start;
  };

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

  const fly = (goal: Goal, duration = 1100, most = farthest) => {
    isMoved = true;
    follow();
    const to = settle({ ...(flight?.to ?? view), ...goal }, most);
    flight = undefined;
    if (isSame(to, view) || matchMedia('(prefers-reduced-motion: reduce)').matches) return show(to);
    // The short way round.
    const azimuth = to.azimuth + Math.atan2(Math.sin(view.azimuth - to.azimuth), Math.cos(view.azimuth - to.azimuth));
    flight = { from: { ...view, azimuth }, to, begin: performance.now(), duration };
    changed();
  };

  return {
    viewAt(now) {
      follow();
      if (flight) {
        const { from, to, begin, duration } = flight;
        const time = clamp((now - begin) / duration, 0, 1);
        if (time === 1) {
          view = to;
          flight = undefined;
        } else {
          const done = 1 - (1 - time) ** 4;
          view = { ...to };
          for (const part of parts) view[part] = from[part] + (to[part] - from[part]) * done;
          view.distance = from.distance * (to.distance / from.distance) ** done;
          changed();
        }
      }
      return seen(view);
    },

    viewOf(goal, most) {
      follow();
      return seen(settle({ ...view, ...goal }, most));
    },

    stop() {
      isMoved ||= !!flight;
      flight = undefined;
    },

    grab(from, to, { closer = 1, turn = 0 } = {}) {
      isMoved = true;
      flight = undefined;
      const old = seen(view);
      const [middleX, middleY] = [lens().x + old.right, lens().y + old.down];
      const next = { ...old, distance: limitDistance(old.distance / closer), azimuth: old.azimuth + turn };
      const [east, south] = groundAt(old, [from[0] - middleX, from[1] - middleY]);
      const [newEast, newSouth] = groundAt(next, [to[0] - middleX, to[1] - middleY]);
      show(settle({ ...next, pitch: view.pitch, x: old.x + east - newEast, y: old.y + south - newSouth }));
    },

    turn(turn, tilt) {
      isMoved = true;
      flight = undefined;
      show(settle({ ...view, azimuth: view.azimuth + turn, pitch: tilted(view, tilt) }));
    },

    fly(...to) {
      fly(...to);
      isMoved = false;
    },

    flyBy({ move = [0, 0], closer = 1, turn = 0, tilt = 0 }) {
      follow();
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
      fly(home());
    },

    isMoved: () => isMoved,
  };
}
