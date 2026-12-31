import type { Camera } from '../map/camera';
import { listenToKeys } from '../map/input';
import { createLabels } from '../map/labels';
import { createPoints, nameAt, placeNames, sightOf, type Places, type Sight } from '../map/points';
import { loadValley, showValley, type MapState } from '../map/start';
import { metre, starts } from '../map/view';
import { createClouds, prepareClouds } from './clouds';
import { openingViews } from './opening';
import { createPace } from './pace';
import { isAbove, type Place } from './places';
import type { CloudsState } from './state';

/** Milliseconds until the drifting clouds are again as at first, seen from where the page opens on a wide screen. */
const wholeDrift = 600_000;
/** Milliseconds in which the cloud top goes about two thirds of the way to where the visitor has set it. */
const glide = 120;

interface CloudsOptions {
  /** The element over the canvas in which the names are written. */
  labels: HTMLElement;
  /** The map follows it by itself. */
  state: CloudsState;
  /** Called with the id of the place whose name or point the visitor presses. */
  choose(id: string): void;
}

export interface CloudsMap extends Camera {
  /** Shows those of the places that are above the clouds. */
  show(places: readonly Place[]): void;
}

/** Draws the valley under the clouds and reports each frame. Without WebGL or the files it returns nothing. */
export async function startClouds(
  canvas: HTMLCanvasElement,
  report: (state?: MapState) => void,
  { labels, state, choose }: CloudsOptions,
): Promise<CloudsMap | undefined> {
  // Every cell also on phones, or summits that count as above the clouds would lie under them.
  const valley = await loadValley(canvas, report, { heights: '/data/raised-heights.bin', stepOnPhones: 1 });
  if (!valley) return;
  const { surface } = valley;
  const shapes = prepareClouds(valley.heights, valley.ground);

  /** As the next frame shows it, in metres. */
  let top = state.get().top;
  let isGliding = false;
  let drift = 0;
  /** When the last frame was drawn; nothing after one that left the picture still. */
  let last: number | undefined;
  let layers = 6;
  const askPace = createPace();

  let all: readonly Place[] = [];
  /** Those above the clouds. */
  let places: Places = [];
  /** Those with a written name: only they have a point and can be chosen. */
  let named: Places = [];
  let sight: Sight | undefined;
  /** The view for which the names were written; empty when they need another look. */
  let writtenFor = '';

  const showAbove = () => {
    const above = all.filter((place) => isAbove(place, top));
    // One step of the cloud top goes only up or only down, so the same number means the same places.
    if (above.length === places.length) return;
    places = placeNames(above, undefined, surface);
    writtenFor = '';
  };
  const writeAgain = () => {
    writtenFor = '';
    changed();
  };
  const names = createLabels(labels, surface, '.glass, .map-credit', writeAgain, choose);

  const { camera, changed } = showValley(valley, {
    surface,
    starts: openingViews(),
    cloudTop: () => top * metre,

    pace(now, mayRest) {
      const answer = askPace(now, mayRest && !isGliding);
      layers = answer.layers;
      return answer;
    },

    build(gl, drawTerrain) {
      const drawClouds = createClouds(gl, shapes);
      const drawPoints = createPoints(gl);
      return (view, lens, width, height) => {
        sight = sightOf(view, lens, width, height, places.length);
        const seenFrom = `${sight.matrix} ${width} ${height}`;
        if (seenFrom !== writtenFor) named = names.write(places, sight);
        writtenFor = seenFrom;
        drawTerrain(sight.matrix, view.distance, false, undefined, false);
        drawClouds({ top, layers, drift }, sight);
        drawPoints(named, sight);

        // Only now, because the camera of this frame was already placed over this cloud top.
        const { top: wanted, isMoving } = state.get();
        const now = performance.now();
        const passed = last === undefined ? 0 : Math.min(100, now - last);
        // As fast on the screen from close by as from afar.
        if (isMoving) drift += (passed * view.distance) / starts.wide.view.distance / wholeDrift;
        isGliding = top !== wanted;
        if (isGliding) {
          top += (wanted - top) * (1 - Math.exp(-passed / glide));
          const isStill = matchMedia('(prefers-reduced-motion: reduce)').matches;
          if (isStill || Math.abs(wanted - top) < 0.5) top = wanted;
          showAbove();
        }
        // The last step of the cloud top needs a frame too.
        const isGoingOn = isMoving || isGliding;
        last = isGoingOn ? now : undefined;
        if (isGoingOn) return 1000 / 60;
      };
    },

    choose(at, reach) {
      const id = names.idAt(at) ?? (sight && nameAt(at, reach, named, sight, surface)?.id);
      if (id) choose(id);
    },
  });
  listenToKeys(labels, camera);
  state.subscribe(changed);

  // `createLabels` finds a new part only when it writes, and from then on hears of its size and its end.
  const hasGlass = (node: Node) => node instanceof Element && (node.matches('.glass') || !!node.querySelector('.glass'));
  new MutationObserver((changes) => {
    if (changes.some(({ addedNodes }) => [...addedNodes].some(hasGlass))) writeAgain();
  }).observe(document.body, { childList: true, subtree: true });

  return {
    ...camera,
    show(next) {
      all = next;
      places = [];
      showAbove();
      writeAgain();
    },
  };
}
