// Runs in the browser: parts of the hours page by themselves, in the layout of the page, with a state that the test gives.
import { h, render, type ComponentChildren } from 'preact';
import { useLayoutEffect } from 'preact/hooks';
import type { Language } from '../../src/languages';
import { Layout } from '../../src/hours/App';
import { Days, HourPeaks, Slider, Times } from '../../src/hours/DayAndTime';
import { currentFrame, setFrame, type Frame } from '../../src/hours/frame';
import Note from '../../src/hours/Note';
import { loadPlace, opening, pictureOf } from '../../src/hours/place';
import Places from '../../src/hours/Places';
import Play from '../../src/hours/Play';
import { drawStars } from '../../src/hours/stars';
import { goToPeak as goTo, openState, useNow, type HoursState, type State } from '../../src/hours/state';
import { sunAt } from '../../src/hours/sun';
import { TodayButton, WayOut } from '../../src/hours/Today';
import type { Place, PlaceId } from '../../src/hours/types';
import View from '../../src/hours/View';
import { texts } from '../../src/texts';

export type PartName =
  | 'View'
  | 'Times'
  | 'WayOut'
  | 'Note'
  | 'Places'
  | 'HourPeaks'
  | 'Days'
  | 'TodayButton'
  | 'Play'
  | 'Slider';

/** The state of the page, with the id of the place instead of its data. */
export type Given = Omit<State, 'place'> & { place: PlaceId };

/** The height of the panel that `View` is told of, in place of the real one. */
const bottom = 200;

let state: HoursState | undefined;
let shown: { parts: PartName[]; language: Language };
let box: HTMLElement;

/** Draws again after the change of the state, not during it, as the page does. */
function Stage() {
  const { parts, language } = shown;
  const shared = { language, texts: texts[language].hours };
  /** The part, if the test asks for it. All but `Places` wait for a state. */
  const only = (name: PartName, part: (given: typeof shared & { state: HoursState }) => ComponentChildren) =>
    parts.includes(name) && state && part({ ...shared, state });
  const today = only('TodayButton', (given) => h(TodayButton, given));
  const now = useNow(state);
  useLayoutEffect(() => {
    if (now && !parts.includes('View')) setFrame(plainFrame(now));
  });

  return h(Layout, {
    texts: shared.texts,
    now,
    view: only('View', (given) => h(View, { ...given, bottom })),
    head: [only('Times', (given) => h(Times, given)), only('WayOut', (given) => h(WayOut, given))],
    note: only('Note', (given) => h(Note, given)),
    controls: [
      parts.includes('Places') && h(Places, { ...shared, state, open }),
      only('HourPeaks', (given) => h(HourPeaks, given)),
      only('Days', (given) => h(Days, given, today)) || today,
    ],
    time: [only('Play', (given) => h(Play, given)), only('Slider', (given) => h(Slider, given))],
  });
}

const draw = () => render(h(Stage, {}), box);

/** In place of what `View` says of its drawing: the sun in the middle, and names of one size over the hour peaks. */
function plainFrame({ place, moment, facing }: State): Frame {
  const { clientWidth: width, clientHeight: height } = box.querySelector('.scene')!;
  const [pixelsPerDegree, horizon] = [12, height - bottom - 30];
  const centre = facing ?? sunAt(moment, place).bearing;
  const names = place.hourPeaks.map(({ bearing, angle }) => {
    const x = width / 2 + (bearing - centre) * pixelsPerDegree;
    return x < 0 || x > width ? undefined : { x, top: horizon - angle * pixelsPerDegree - 80 };
  });
  return { pixelsPerDegree, centre, horizon, width, height, picture: pictureOf(place.id), top: place.top, names };
}

function follow(first: State) {
  state = openState(first);
  draw();
}

/** What the page does with the first place that arrives. */
const open = (place: Place) => {
  if (!state) follow({ live: false, playing: false, ...opening(place) });
};

/** Shows the parts. Without a state they are as before a place is there. */
export async function show(language: Language, parts: PartName[], given?: Given) {
  shown = { parts, language };
  if (!box) {
    box = document.createElement('div');
    box.style.display = 'contents';
    document.querySelector('main')!.replaceChildren(box);
    await document.fonts.ready;
  }
  state = undefined;
  if (given) follow({ ...given, place: await loadPlace(given.place) });
  else draw();
}

export function get(): Given {
  const { place, ...rest } = state!.get();
  return { ...rest, place: place.id };
}

export async function set({ place, ...change }: Partial<Given>) {
  state!.set({ ...change, ...(place && { place: await loadPlace(place) }) });
}

export const goToPeak = (peak: number) => goTo(state!, peak);

/** Where the view, or what stands in for it, says that things are. */
export function frame() {
  const { picture, ...rest } = currentFrame()!;
  return rest;
}

/** Draws the stars of the present state on an empty canvas over the scene, `canvas.stars`, as `View` does under its mountains. */
export function stars(strength = 1) {
  const { place, moment } = state!.get();
  const { width, height, centre, horizon, pixelsPerDegree } = currentFrame()!;
  const scene = box.querySelector('.scene')!;
  const canvas = scene.querySelector<HTMLCanvasElement>('canvas.stars') ?? document.createElement('canvas');
  Object.assign(canvas, { className: 'stars', width, height });
  canvas.style.cssText = 'position: absolute; inset: 0; background: #000';
  scene.append(canvas);
  const toX = (bearing: number) => width / 2 + (bearing - centre) * pixelsPerDegree;
  const toY = (angle: number) => horizon - angle * pixelsPerDegree;
  drawStars(canvas.getContext('2d')!, moment, place, toX, toY, strength, () => stars(strength));
}
