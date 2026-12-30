import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { written } from '../number';
import { isPhone, letterSize, setFrame, type Frame } from './frame';
import { besideLine, fontsOf, overlap, placeNames, sizesOf, type Box } from './labels';
import { pictureOf } from './place';
import { drawStars } from './stars';
import { goToPeak, useNow } from './state';
import { dayOf, horizonAt, isInLine, isLit, readDay, sunAt, within, type Day, type Sun } from './sun';
import type { HourPeak, HoursTexts, PartProps, Place } from './types';
import './View.css';

interface Props extends PartProps {
  /** The height of the panel that covers the lower edge, in CSS pixels. */
  bottom: number;
}

type Colour = readonly [red: number, green: number, blue: number];

/** What the skyline pictures show, in degrees. */
const shown = { from: 35, to: 325, lowest: -7 };
const picturePixelsPerDegree = 24;

const red = '#c8102e';
/** Under this angle of the sun, what is written over the sky is white. */
export const dark = -1.7;
/** Pixels that a pointer may slip between press and release and still choose. */
const slipLimit = 5;
/** The buttons for looking around: how far their upper edge lies over the horizon, and their size, as in `View.css`. */
const turn = { above: 60, size: 44 };
/** Degrees for one press of a button. */
const buttonStep = 15;
/** Degrees for one press of a key. */
const keySteps: Partial<Record<string, number>> = { ArrowLeft: -5, ArrowRight: 5 };

const mix = (from: number, to: number, share: number) => from + (to - from) * share;
const smooth = (share: number) => share * share * (3 - 2 * share);
const mixColours = (from: Colour, to: Colour, share: number): Colour => [
  mix(from[0], to[0], share),
  mix(from[1], to[1], share),
  mix(from[2], to[2], share),
];
const css = (colour: Colour, alpha = 1) => `rgba(${colour.map(Math.round).join()}, ${alpha})`;

/** The colours of the sky by the angle of the sun: at its top, at the horizon, and of the ground below. */
const skies: (readonly [angle: number, top: Colour, low: Colour, ground: Colour])[] = [
  [-18, [13, 18, 28], [28, 35, 49], [22, 27, 36]],
  [-12, [19, 26, 41], [44, 54, 75], [27, 33, 44]],
  [-6, [43, 58, 90], [127, 127, 152], [58, 65, 80]],
  [-1, [111, 139, 181], [232, 191, 160], [164, 165, 173]],
  [4, [147, 180, 216], [240, 220, 203], [216, 218, 223]],
  [14, [165, 198, 230], [227, 237, 245], [240, 242, 245]],
  [90, [156, 193, 229], [223, 235, 245], [245, 245, 247]],
];

/** The veil over the mountains by the angle of the sun: its colour and its strength. */
const veils: (readonly [angle: number, colour: Colour, strength: number])[] = [
  [-18, [31, 40, 57], 0.85],
  [-12, [37, 48, 71], 0.82],
  [-6, [76, 88, 119], 0.66],
  [-1, [143, 147, 168], 0.38],
  [4, [230, 199, 174], 0.2],
  [14, [240, 228, 216], 0],
];

/** The two rows around an angle, and how far it lies between them. */
function around<Row extends readonly [angle: number, ...unknown[]]>(rows: Row[], angle: number) {
  const next = rows.findIndex(([at]) => at >= angle);
  // Beyond either end the outermost row holds.
  const after = rows.at(next)!;
  const before = next > 0 ? rows[next - 1]! : after;
  return { before, after, share: before === after ? 0 : (angle - before[0]) / (after[0] - before[0]) };
}

function skyAt(angle: number) {
  const { before, after, share } = around(skies, angle);
  return {
    top: mixColours(before[1], after[1], share),
    low: mixColours(before[2], after[2], share),
    ground: mixColours(before[3], after[3], share),
  };
}

function veilAt(angle: number) {
  const { before, after, share } = around(veils, angle);
  return css(mixColours(before[1], after[1], share), mix(before[2], after[2], share));
}

/** The last night that was looked up: from sunset to sunrise. */
let night: { place: Place; from: number; to: number; sunset: number; sunrise: number } | undefined;

/** Where the view turns by itself: to the sun by day, and through the night back from sunset to sunrise. */
function bearingToFollow(moment: number, place: Place, sun: Sun) {
  if (sun.angle > 0) return sun.bearing;
  if (night?.place !== place || moment < night.from || moment > night.to) {
    const step = 5 * 60_000;
    let [from, to] = [moment, moment];
    while (sunAt(from, place).angle <= 0) from -= step;
    while (sunAt(to, place).angle <= 0) to += step;
    night = { place, from, to, sunset: sunAt(from, place).bearing, sunrise: sunAt(to, place).bearing };
  }
  return mix(night.sunset, night.sunrise, smooth((moment - night.from) / (night.to - night.from)));
}

/**
 * How far down the head reaches, from the sizes in `App.css`, `DayAndTime.css` and `Today.css`: on a phone at night, with
 * one line for the sentence, and on a tablet by day, with two.
 */
const headFoot = (small: boolean, rem: number) => (small ? 120 + 3.9 * rem : 92 + 10 * rem);

/** What a drawing goes by: the moment, and where things are on the screen, in CSS pixels. */
interface Scene extends Pick<Frame, 'width' | 'height' | 'horizon' | 'pixelsPerDegree' | 'centre'> {
  place: Place;
  moment: number;
  day: Day;
  sun: Sun;
  /** The sun is over the mountains. */
  isAbove: boolean;
  /** On a phone. */
  small: boolean;
  /** The size of letters that the visitor has set. */
  rem: number;
  /** The bearings between which the middle stays, so that the picture fills the screen. */
  first: number;
  last: number;
  toX: (bearing: number) => number;
  toY: (angle: number) => number;
}

interface Size {
  width: number;
  height: number;
  rem: number;
}

function sceneAt(place: Place, moment: number, facing: number | undefined, bottom: number, size: Size): Scene {
  const { width, height, rem } = size;
  const small = isPhone();
  const day = readDay(dayOf(moment), place);
  const sun = sunAt(moment, place);

  // One scale for both axes and the whole day: the highest sun fits, and the highest ridge with a name over it.
  const horizon = height - bottom - (small ? 26 : 34);
  const highest = Math.max(day.highest + 2, Math.max(...place.horizon) / 100 + (small ? 5.3 : 6));
  // On a phone the names of the hour peaks stay below the head, also over the way out of the night. On a tablet only the
  // left one of two names reaches it.
  const { name, line } = sizesOf(small, rem);
  const room = horizon - line - 2 * name - headFoot(small, rem);
  const isUnder = small || (width <= 1200 && place.hourPeaks.length > 1);
  const below = isUnder ? Math.max(4, room / Math.max(...place.hourPeaks.map(({ angle }) => angle))) : Infinity;
  const fitting = Math.min(small ? 12 : 15, below, (horizon - (small ? 56 : 26)) / highest);
  // The picture, 290 degrees wide, always reaches both edges of the screen.
  const pixelsPerDegree = Math.max(width / 288, fitting);

  const half = width / 2 / pixelsPerDegree;
  const [first, last] = [shown.from + half, shown.to - half];
  const centre = within(facing ?? bearingToFollow(moment, place, sun), first, last);
  return {
    ...size,
    ...{ place, moment, day, sun, small, horizon, pixelsPerDegree, centre, first, last },
    isAbove: isLit(sun, place),
    toX: (bearing) => width / 2 + (bearing - centre) * pixelsPerDegree,
    toY: (angle) => horizon - angle * pixelsPerDegree,
  };
}

type Pen = CanvasRenderingContext2D;

/** Empties a canvas in the size of the scene, and gives its pen in CSS pixels. */
function prepare(canvas: HTMLCanvasElement, { width, height }: Scene): Pen {
  const density = Math.min(devicePixelRatio, 2);
  const [columns, rows] = [Math.round(width * density), Math.round(height * density)];
  if (canvas.width !== columns) canvas.width = columns;
  if (canvas.height !== rows) canvas.height = rows;
  const pen = canvas.getContext('2d')!;
  pen.setTransform(density, 0, 0, density, 0, 0);
  pen.clearRect(0, 0, width, height);
  return pen;
}

function circle(pen: Pen, x: number, y: number, radius: number) {
  pen.beginPath();
  pen.arc(x, y, radius, 0, 2 * Math.PI);
}

function drawLine(pen: Pen, x: number, from: number, to: number, colour: string, width: number) {
  pen.beginPath();
  pen.moveTo(x, from);
  pen.lineTo(x, to);
  pen.lineWidth = width;
  pen.strokeStyle = colour;
  pen.stroke();
}

type IsUnderHead = (box: Box) => boolean;

/** Tells what would run through the title, the times, the sentence or the way out of the night, as they are now. */
function lookAtHead(view: HTMLElement): IsUnderHead {
  const { left: x, top: y } = view.getBoundingClientRect();
  const range = document.createRange();
  // One box for each line, since the last line of the sentence is often short.
  const lines = [...view.parentElement!.querySelectorAll('.head :is(h1, p, .way-out)')].flatMap((part) => {
    range.selectNodeContents(part);
    return Array.from(range.getClientRects(), ({ left, top, right, bottom }): Box => {
      return { left: left - x, top: top - y, right: right - x, bottom: bottom - y };
    });
  });
  return (box) => lines.some((line) => overlap(line, box));
}

function drawSky(canvas: HTMLCanvasElement, scene: Scene, isUnderHead: IsUnderHead, redraw: () => void) {
  const { place, moment, day, sun, isAbove, small, width, height, horizon, pixelsPerDegree, toX, toY } = scene;
  const pen = prepare(canvas, scene);
  const { top, low, ground } = skyAt(sun.angle);
  const [x, y] = [toX(sun.bearing), toY(sun.angle)];

  const air = pen.createLinearGradient(0, 0, 0, horizon);
  air.addColorStop(0, css(top));
  air.addColorStop(1, css(low));
  pen.fillStyle = air;
  pen.fillRect(0, 0, width, horizon + 1);
  const below = pen.createLinearGradient(0, horizon, 0, horizon + 8 * pixelsPerDegree);
  below.addColorStop(0, css(low));
  below.addColorStop(1, css(ground));
  pen.fillStyle = below;
  pen.fillRect(0, horizon, width, height - horizon);

  if (sun.angle < -5) drawStars(pen, moment, place, toX, toY, Math.min(1, (-5 - sun.angle) / 7), redraw);

  if (sun.angle > -9) {
    const strength = Math.min(1, (sun.angle + 9) / 9) * (sun.angle > 14 ? 0.75 : 1);
    const day = within(sun.angle / 10, 0, 1);
    const light: Colour = sun.angle > 10 ? [255, 250, 238] : [255, mix(190, 240, day), mix(140, 215, day)];
    const middle = Math.min(y, horizon + 20);
    const glow = pen.createRadialGradient(x, middle, 0, x, middle, small ? 150 : 260);
    glow.addColorStop(0, css(light, 0.9 * strength));
    glow.addColorStop(0.35, css(light, 0.38 * strength));
    glow.addColorStop(1, css(light, 0));
    pen.fillStyle = glow;
    pen.fillRect(0, 0, width, horizon);
  }

  pen.fillStyle = sun.angle < dark ? '#ffffff66' : '#1d1d1f55';
  for (const [bearing, angle] of day.path) {
    const [dotX, dotY] = [toX(bearing), toY(angle)];
    // Nor between the lines of the head.
    if (isUnderHead({ left: dotX - 16, top: dotY - 16, right: dotX + 16, bottom: dotY + 16 })) continue;
    circle(pen, dotX, dotY, 1.1);
    pen.fill();
  }

  if (isAbove) {
    circle(pen, x, y, sizesOf(small).sun);
    pen.fillStyle = red;
    pen.fill();
  }
}

function drawMountains(canvas: HTMLCanvasElement, scene: Scene) {
  const { place, sun, width, height, horizon, pixelsPerDegree, centre, toY } = scene;
  const picture = pictureOf(place.id);
  const pen = prepare(canvas, scene);
  const top = toY(place.top);
  const high = toY(shown.lowest) - top;

  const from = (centre - width / 2 / pixelsPerDegree - shown.from) * picturePixelsPerDegree;
  const wide = (width / pixelsPerDegree) * picturePixelsPerDegree;
  pen.imageSmoothingQuality = 'high';
  pen.drawImage(picture, from, 0, wide, picture.naturalHeight, 0, top, width, high);

  pen.globalCompositeOperation = 'source-atop';
  // A little darker while the sun is behind them.
  const behind = sun.angle > 0 ? smooth(within((horizonAt(place, sun.bearing) - sun.angle + 0.4) / 0.8, 0, 1)) : 0;
  for (const veil of [css([120, 136, 162], 0.16 * behind), veilAt(sun.angle)]) {
    pen.fillStyle = veil;
    pen.fillRect(0, top, width, high);
  }

  // Their foot fades into the ground.
  pen.globalCompositeOperation = 'destination-out';
  const foot = pen.createLinearGradient(0, toY(-1), 0, toY(shown.lowest));
  foot.addColorStop(0, '#0000');
  foot.addColorStop(1, '#000');
  pen.fillStyle = foot;
  pen.fillRect(0, horizon, width, height - horizon);
  pen.globalCompositeOperation = 'source-over';
}

const compass = [
  ['northEast', 45],
  ['east', 90],
  ['southEast', 135],
  ['south', 180],
  ['southWest', 225],
  ['west', 270],
  ['northWest', 315],
] as const;

/** An hour peak on the screen, with the edges of its name. */
interface ShownPeak {
  x: number;
  y: number;
  left: number;
  right: number;
  top: number;
}

/** What the names say and where they stand on the whole circle. */
interface Lettered {
  names: ReturnType<typeof placeNames>;
  under: (peak: HourPeak) => string;
  directions: HoursTexts['view']['compass'];
  family: string;
}

/** Writes the names, and gives each hour peak on the screen, or nothing for one out of sight. */
function drawNames(
  canvas: HTMLCanvasElement,
  scene: Scene,
  isUnderHead: IsUnderHead,
  { names, under, directions, family }: Lettered,
) {
  const { place, sun, isAbove, small, rem, width, horizon, toX, toY } = scene;
  const pen = prepare(canvas, scene);
  const sizes = sizesOf(small, rem);
  const fonts = fontsOf(small, rem);
  const [sunX, sunY] = [toX(sun.bearing), toY(sun.angle)];
  const ink: Colour = sun.angle < dark ? [255, 255, 255] : [29, 29, 31];
  const { top, low } = skyAt(sun.angle);
  const halo = css(mixColours(top, low, 0.6), 0.75);

  pen.lineJoin = 'round';
  const write = (text: string, x: number, y: number, font: string, colour: string, around: number) => {
    pen.font = `${font} ${family}`;
    pen.lineWidth = around;
    pen.strokeStyle = halo;
    pen.strokeText(text, x, y);
    pen.fillStyle = colour;
    pen.fillText(text, x, y);
  };
  /** From the whole circle to the screen. */
  const across = toX(0);

  pen.textAlign = 'center';
  for (const [direction, bearing] of compass) {
    const x = toX(bearing);
    if (x < 30 || x > width - 30) continue;
    write(directions[direction], x, horizon + sizes.other + (small ? 3 : 7), fonts.other, css(ink, 0.8), 3);
  }

  const peaks = place.hourPeaks.map((peak, number): ShownPeak | undefined => {
    const [x, y] = [toX(peak.bearing), toY(peak.angle)];
    if (x < 8 || x > width - 8) return undefined;
    const box = names.hourPeaks[number]!;
    // Large letters of a single name grow only until it fills half the width, so that it fits on one of its sides.
    const isSingle = place.hourPeaks.length === 1;
    const wanted = across + box.right - x;
    const reach = isSingle ? Math.min(wanted, width / 2) : wanted;
    const ownRem = (reach / wanted) * rem;
    const { name: nameSize } = sizesOf(small, ownRem);
    const ownFonts = fontsOf(small, ownRem);
    const isAtSun = isInLine(sun, peak);
    const isOver = isAtSun && isAbove;
    const colour = isAtSun ? red : css(ink);

    // The name stands over the sun when it would lie under it.
    const isCovered = isOver && sunY > horizon + box.top - sizes.sun - 6;
    const raised = sunY - sizes.sun - 8;

    let [left, right] = [across + box.left, x + reach];
    // At the edge of the screen a single name goes to the other side of its line, if it fits there.
    const mirrored = 2 * x - right;
    if (isSingle && right > width && mirrored >= 0) [left, right] = [mirrored, 2 * x - left];
    // Under the head it stays where it is: the sun then touches only the end of its letters.
    const isRaised = isCovered && !isUnderHead({ left, top: raised - 2 * nameSize, right, bottom: raised });
    const bottom = isRaised ? raised : horizon + box.bottom;
    const top = bottom - (box.bottom - box.top);
    // On a low screen a high peak can stand behind the head: then a tap chooses only the summit.
    if (isUnderHead({ left, top: bottom - 2 * nameSize, right, bottom: y })) return { x, y, left: x, right: x, top };

    drawLine(pen, x, y - 3, bottom - nameSize - 12, colour, 1.4);
    if (isOver) drawLine(pen, x, y - 3, sunY + sizes.sun, red, 1.4);
    const isLeft = left + right < 2 * x;
    // Two names cannot change sides without covering each other: the outer one fades while the edge cuts it.
    const strength = isSingle ? 1 : within(1 + Math.min(left, width - right) / 24, 0, 1);
    const textX = isLeft ? x - besideLine : x + besideLine;
    pen.textAlign = isLeft ? 'right' : 'left';
    pen.globalAlpha = strength;
    write(peak.name, textX, bottom - nameSize - 4, ownFonts.name, colour, 4);
    write(under(peak), textX, bottom - 3, ownFonts.under, colour, 4);
    pen.globalAlpha = 1;
    // Where no name shows, a tap chooses only the peak and its line.
    if (!strength) [left, right] = [x, x];
    return { x, y, left, right, top };
  });

  pen.textAlign = 'center';
  for (const { peak, ...box } of names.others) {
    const [x, left, right, bottom] = [toX(peak.bearing), across + box.left, across + box.right, horizon + box.bottom];
    // It fades out before the edge would cut it, or a button for looking around would cover it.
    const isAtButton = box.bottom > -turn.above && box.top < turn.size - turn.above;
    const edge = isAtButton ? turn.size + (small ? 6 : 14) : 0;
    const strength = within((Math.min(left, width - right) - edge) / 24, 0, 1);
    if (!strength || isUnderHead({ left, top: horizon + box.top, right, bottom })) continue;
    pen.globalAlpha = strength;
    drawLine(pen, x, toY(peak.angle) - 3, bottom - 1, css(ink, 0.5), 1);
    write(peak.name, x, bottom - 4, fonts.other, css(ink, 0.82), 3.5);
    pen.globalAlpha = 1;
  }

  // The sun behind the mountains.
  if (sun.angle > 0 && !isAbove) {
    circle(pen, sunX, sunY, sizes.sun);
    pen.lineWidth = 5;
    pen.strokeStyle = '#ffffffb0';
    pen.stroke();
    pen.setLineDash([4, 4]);
    pen.lineWidth = 2;
    pen.strokeStyle = red;
    pen.stroke();
    pen.setLineDash([]);
  }
  return peaks;
}

const arrows = { left: 'M17 10H3m6-6-6 6 6 6', right: 'M3 10h14m-6-6 6 6-6 6' };

const Arrow = ({ to }: { to: keyof typeof arrows }) => (
  <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
    <path d={arrows[to]} />
  </svg>
);

/** The sky, the sun, the mountains and the names, and the ways to look around. */
export default function View({ state, texts, language, bottom }: Props) {
  const { place, moment, facing } = useNow(state);
  const [size, setSize] = useState<Size>();
  /** Counts what is drawn and arrived late: the stars and the font. */
  const [arrived, setArrived] = useState(0);
  const redraw = () => setArrived((count) => count + 1);
  const surface = useRef<HTMLDivElement>(null);
  const sky = useRef<HTMLCanvasElement>(null);
  const mountains = useRef<HTMLCanvasElement>(null);
  const letters = useRef<HTMLCanvasElement>(null);
  /** The hour peaks of the last drawing. */
  const peaks = useRef<(ShownPeak | undefined)[]>([]);
  /** Where the finger or the mouse button came down, and the bearing in the middle then. */
  const press = useRef<{ x: number; y: number; centre: number; isDrag: boolean } | undefined>(undefined);
  const { view } = texts;

  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { inlineSize: width, blockSize: height } = entry!.borderBoxSize[0]!;
      setSize({ width, height, rem: letterSize() });
    });
    observer.observe(surface.current!);
    document.fonts.addEventListener('loadingdone', redraw);
    return () => {
      observer.disconnect();
      document.fonts.removeEventListener('loadingdone', redraw);
    };
  }, []);

  const scene = size && sceneAt(place, moment, facing, bottom, size);

  const lettered = useMemo((): Lettered | undefined => {
    if (!scene) return undefined;
    const pen = letters.current!.getContext('2d')!;
    const family = getComputedStyle(surface.current!).fontFamily;
    const widthOf = (text: string, font: string) => {
      pen.font = `${font} ${family}`;
      return pen.measureText(text).width;
    };
    const under = ({ hour, height }: HourPeak) =>
      view.underName.replace('{hour}', texts.hourWords[hour]!.name).replace('{height}', written(language, height));
    const names = placeNames(place, scene.pixelsPerDegree, { small: scene.small, rem: scene.rem, widthOf, under });
    return { names, under, directions: view.compass, family };
  }, [place, scene?.pixelsPerDegree, scene?.small, scene?.rem, texts, language, arrived]);

  // Not after every change of the state: a note or the play alone changes nothing here.
  useLayoutEffect(() => {
    if (!scene || !lettered) return;
    const isUnderHead = lookAtHead(surface.current!.parentElement!);
    drawSky(sky.current!, scene, isUnderHead, redraw);
    drawMountains(mountains.current!, scene);
    peaks.current = drawNames(letters.current!, scene, isUnderHead, lettered);
    const { pixelsPerDegree, centre, horizon, width, height } = scene;
    const names = peaks.current.map((peak) => peak && { x: peak.x, top: peak.top });
    setFrame({ pixelsPerDegree, centre, horizon, width, height, picture: pictureOf(place.id), top: place.top, names });
  }, [place, moment, scene?.centre, bottom, size, lettered]);

  const face = (bearing: number) => state.set({ facing: bearing });
  const [isFirst, isLast] = scene ? [scene.centre < scene.first + 0.1, scene.centre > scene.last - 0.1] : [];

  /** Goes to the hour peak that is touched, or whose name is. */
  const choose = ({ clientX, clientY }: PointerEvent) => {
    const box = surface.current!.getBoundingClientRect();
    const [x, y] = [clientX - box.left, clientY - box.top];
    const number = peaks.current.findIndex((peak) => {
      if (!peak || y < peak.top - 8 || y > peak.y + 30) return false;
      return x > Math.min(peak.left, peak.x - 14) && x < Math.max(peak.right, peak.x + 14);
    });
    if (number >= 0) goToPeak(state, number);
  };

  return (
    <div class="view">
      <canvas ref={sky} class="sky" aria-hidden="true" />
      <canvas ref={mountains} class="mountains" aria-hidden="true" />
      <canvas ref={letters} class="names" aria-hidden="true" />
      <div
        ref={surface}
        class="surface"
        tabIndex={0}
        role="application"
        aria-label={view.label}
        onKeyDown={(event) => {
          const step = keySteps[event.key];
          // With one of these keys an arrow belongs to the browser, such as for the way back.
          if (!scene || !step || event.altKey || event.ctrlKey || event.metaKey) return;
          event.preventDefault();
          face(scene.centre + step);
        }}
        onPointerDown={(event) => {
          if (!scene || !event.isPrimary || event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          press.current = { x: event.clientX, y: event.clientY, centre: scene.centre, isDrag: false };
        }}
        onPointerMove={(event) => {
          const from = press.current;
          if (!scene || !from || !event.isPrimary) return;
          const way = event.clientX - from.x;
          from.isDrag ||= Math.abs(way) > slipLimit;
          if (from.isDrag) face(from.centre - way / scene.pixelsPerDegree);
        }}
        onPointerUp={(event) => {
          const from = press.current;
          if (!from || !event.isPrimary) return;
          press.current = undefined;
          if (!from.isDrag && Math.abs(event.clientY - from.y) <= slipLimit) choose(event);
        }}
        // The finger scrolls the page.
        onPointerCancel={() => (press.current = undefined)}
      />
      {scene && (
        <>
          <button
            class="turn east"
            style={{ top: `${scene.horizon - turn.above}px` }}
            aria-label={view.east}
            // A button with `disabled` would lose the focus at the end of the picture.
            aria-disabled={isFirst || undefined}
            onClick={() => {
              if (!isFirst) face(scene.centre - buttonStep);
            }}
          >
            <Arrow to="left" />
          </button>
          <button
            class="turn west"
            style={{ top: `${scene.horizon - turn.above}px` }}
            aria-label={view.west}
            aria-disabled={isLast || undefined}
            onClick={() => {
              if (!isLast) face(scene.centre + buttonStep);
            }}
          >
            <Arrow to="right" />
          </button>
          {facing !== undefined && (
            <button
              class="back-to-sun"
              style={{ bottom: `${scene.height - scene.horizon + 8}px` }}
              onClick={() => {
                state.set({ facing: undefined });
                // This button goes away.
                surface.current!.focus();
              }}
            >
              {view.backToSun}
            </button>
          )}
        </>
      )}
    </div>
  );
}
