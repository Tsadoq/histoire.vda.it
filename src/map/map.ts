import riverAvif from '../pictures/river.avif';
import riverWebp from '../pictures/river.webp';
import { createArcs, placeArcs } from './arcs';
import { farthestForAll, type Camera } from './camera';
import { bestDirection, buildCut, createCutWalls, type Cut } from './cut';
import { fitPlaces, type Part } from './fit';
import { createLabels } from './labels';
import { createPoints, nameAt, placeNames, sightOf, type Places, type ShownName, type Sight, type Spot } from './points';
import { loadValley, showValley, type MapState } from './start';
import { groundOf, type Place, type Surface } from './surface';

/**
 * What lies over the map: the row of the filter as a whole, because its buttons move sideways, and the panel of the search
 * also while it is closed.
 */
const overMap = '.glass, .map-credit, .filter-row, .search-panel';

interface NamesOptions {
  /** The element over the canvas in which the names are written. */
  labels: HTMLElement;
  /** Called when the visitor clicks or taps on a name. */
  choose(id: string): void;
}

export interface NamesMap extends Camera {
  /** Shows these names in place of those before, and marks the chosen one. */
  show(names: readonly ShownName[], chosen?: string): void;
  /** Whether the terrain reaches this place, in map units. */
  hasGround(x: number, y: number): boolean;
  /** Draws an arc between the two places of each pair, in place of the arcs before. */
  join(pairs: readonly (readonly [Place, Place])[]): void;
  /** Flies to where all these places show in a part of the canvas. */
  flyToAll(places: readonly Place[], part: Part): void;
  /**
   * Turns the river grey and the ground a little paler, so that red and the other colours belong to the names and the
   * arcs between them.
   */
  mute(isMuted: boolean): void;
  /**
   * Opens the ground at a place inside the region, in place of a cut before, and returns the direction. Without one it
   * takes the best one, on the side that is closer to the present view.
   */
  openCut(place: Place, direction?: number): number;
  /** Flies to where the whole wall of the cut shows in a part of the canvas, seen from its front. */
  faceCut(part: Part): void;
  closeCut(): void;
}

/** Draws the valley with the names, as `showValley` says. It has no names until `show`. */
export async function startMap(
  canvas: HTMLCanvasElement,
  report: (state?: MapState) => void,
  { labels, choose }: NamesOptions,
): Promise<NamesMap | undefined> {
  const valley = await loadValley(canvas, report, {
    heights: '/data/heights.bin',
    river: [riverAvif, riverWebp],
    stepOnPhones: 2,
  });
  if (!valley) return;
  const { surface } = valley;

  let cut: Cut | undefined;
  /** The ground as it is drawn: lower than `surface` exactly where the cut leaves it out. */
  const openedSurface: Surface = {
    ...surface,
    height(x, y) {
      const height = surface.height(x, y);
      return cut?.covers(x, y) ? Math.min(height, cut.floor) : height;
    },
  };
  let arcs = placeArcs([], surface);
  let isMuted = false;
  let places: Places = [];
  /** Those of `places` whose ground is drawn. */
  let standing: Places = [];
  let sight: Sight | undefined;
  const names = createLabels(labels, openedSurface, overMap, () => changed());
  const { camera, lens, size, changed } = showValley(valley, {
    surface: openedSurface,

    build(gl, drawTerrain) {
      const drawCutWalls = createCutWalls(gl);
      const drawPoints = createPoints(gl);
      const drawArcs = createArcs(gl);
      return (view, lens, width, height) => {
        sight = sightOf(view, lens, width, height, places.length);
        drawTerrain(sight.matrix, view.distance, isMuted, cut);
        if (cut) drawCutWalls(cut, sight);
        drawPoints(standing, sight);
        drawArcs(arcs, sight);
        names.write(standing, sight);
      };
    },

    choose(at, reach) {
      // A written name is larger than the points around it, which could be meant only by chance.
      const id = names.idAt(at) ?? (sight && nameAt(at, reach, standing, sight, openedSurface)?.id);
      if (id) choose(id);
    },
  });
  const showStanding = () => {
    standing = places.filter(({ ground, height }) => openedSurface.height(...ground) >= height);
    changed();
  };
  const flyToFit = (spots: readonly Spot[], part: Part, side?: Parameters<typeof fitPlaces>[3]) =>
    camera.fly(fitPlaces(spots, part, { camera, lens: lens(), size: size() }, side), undefined, farthestForAll);
  return {
    ...camera,
    hasGround: (x, y) => surface.height(x, y) > 0,

    show(names, chosen) {
      places = placeNames(names, chosen, surface);
      showStanding();
    },

    join(pairs) {
      arcs = placeArcs(pairs, surface);
      changed();
    },

    flyToAll(places, part) {
      if (!places.length) return;
      const spots = places.map((place) => ({ ...place, height: groundOf(surface, place).height }));
      flyToFit(spots, part);
    },

    mute(next) {
      isMuted = next;
      changed();
    },

    openCut(place, direction = bestDirection(surface, place, camera.viewAt(performance.now()).azimuth)) {
      cut = buildCut(surface, place, direction);
      showStanding();
      return direction;
    },

    faceCut(part) {
      if (cut) flyToFit(cut.edges, part, { azimuth: cut.direction, pitch: 0.34 });
    },

    closeCut() {
      cut = undefined;
      showStanding();
    },
  };
}
