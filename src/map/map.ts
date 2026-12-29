import reliefAvif from '../pictures/relief.avif';
import reliefWebp from '../pictures/relief.webp';
import riverAvif from '../pictures/river.avif';
import riverWebp from '../pictures/river.webp';
import { createArcs, placeArcs } from './arcs';
import { createCamera, farthestForAll, type Camera } from './camera';
import { keepContext } from './context';
import { bestDirection, buildCut, createCutWalls, type Cut } from './cut';
import { fitPlaces, type Part } from './fit';
import { buildGround, type Ground } from './ground';
import { readHeights } from './heights';
import { listen } from './input';
import { createLabels } from './labels';
import { createPoints, nameAt, placeNames, sightOf, type Places, type ShownName, type Sight, type Spot } from './points';
import { createSurface, groundOf, type Place, type Surface } from './surface';
import { createTerrain, type Pictures } from './terrain';
import { smallScreen, startLens, starts } from './view';

/** `failed` when the files did not arrive, `notAvailable` when the browser cannot draw the map. */
export type MapState = 'drawn' | 'failed' | 'notAvailable';

/** Asks up to five times, with longer and longer pauses, 6 seconds in all. */
export async function load<Content>(address: string, read: (file: Response) => Promise<Content>): Promise<Content> {
  for (let pause = 400; ; pause *= 2) {
    try {
      const file = await fetch(address);
      if (!file.ok) throw new Error(`${address} answers ${file.status}.`);
      return await read(file);
    } catch (error) {
      if (pause > 3200) throw error;
      await new Promise((resume) => setTimeout(resume, pause));
    }
  }
}

/** Returns what decodes the picture: when WebKit loses a context, it can lose the decoded pictures too, without an error. */
async function loadPicture(avif: ImageMetadata, webp: ImageMetadata): Promise<() => Promise<ImageBitmap>> {
  const read = async ({ src }: ImageMetadata) => {
    const bytes = await load(src, (file) => file.arrayBuffer());
    const decode = () => createImageBitmap(new Blob([bytes]), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    // Fails when the browser does not know the format.
    (await decode()).close();
    return decode;
  };
  return read(avif).catch(() => read(webp));
}

const loadFiles = () =>
  Promise.all([
    load('/data/heights.bin', readHeights),
    loadPicture(reliefAvif, reliefWebp),
    loadPicture(riverAvif, riverWebp),
  ]);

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

/**
 * Puts everything that the map shows on the graphics card, and returns the function that draws it. The browser can drop
 * it all; then this runs again, so what is not put there from here does not come back.
 */
function buildScene(gl: WebGL2RenderingContext, ground: Ground, pictures: Pictures) {
  const drawTerrain = createTerrain(gl, ground, pictures);
  const drawCutWalls = createCutWalls(gl);
  const drawPoints = createPoints(gl);
  const drawArcs = createArcs(gl);
  gl.enable(gl.DEPTH_TEST);

  return (sight: Sight, distance: number, places: Places, arcs: Float32Array, isMuted: boolean, cut?: Cut) => {
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    drawTerrain(sight.matrix, distance, isMuted, cut);
    if (cut) drawCutWalls(cut, sight);
    drawPoints(places, sight);
    drawArcs(arcs, sight);
  };
}

/**
 * Draws the valley on the canvas, again whenever the camera moves, the canvas changes its size or the browser had
 * dropped the map, and reports each frame; from a loss until the next frame it reports `undefined`, as if the map were
 * not drawn yet. Without WebGL or the files there is no camera. It has no names until `show`.
 */
export async function startMap(
  canvas: HTMLCanvasElement,
  report: (state?: MapState) => void,
  { labels, choose }: NamesOptions,
): Promise<NamesMap | undefined> {
  // Dense screens hide the steps at the edges by themselves.
  const gl = canvas.getContext('webgl2', { antialias: devicePixelRatio < 2 });
  if (!gl) return void report('notAvailable');

  // From the start, because the context can also be lost, or the page left, while the files load.
  keepContext(canvas, gl);

  const files = await loadFiles().catch(() => null);
  if (!files) return void report('failed');
  const [heights, decodeRelief, decodeRiver] = files;

  const small = matchMedia(smallScreen);
  const ground = buildGround(heights, small.matches ? 2 : 1);
  const surface = createSurface(heights, ground.walls);
  let drawScene: ReturnType<typeof buildScene> | undefined;

  const start = () => (small.matches ? starts.small : starts.wide);
  const size = () => ({ width: canvas.clientWidth, height: canvas.clientHeight });
  const lens = () => startLens(start().picture, canvas.clientWidth, canvas.clientHeight);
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
  let nextFrame = 0;
  const changed = () => {
    nextFrame ||= requestAnimationFrame(draw);
  };
  const names = createLabels(labels, openedSurface, changed);
  const draw = (now: number) => {
    cancelAnimationFrame(nextFrame);
    nextFrame = 0;
    // The camera also moves on while there is nothing to draw on.
    const view = camera.viewAt(now);
    if (!drawScene || gl.isContextLost()) return;
    const { width, height } = size();
    // The density changes without a new size when the window goes to another screen.
    const density = Math.min(devicePixelRatio, 2);
    const [across, down] = [Math.round(width * density), Math.round(height * density)];
    // Setting a size empties the canvas, also when it is the same.
    if (canvas.width !== across) canvas.width = across;
    if (canvas.height !== down) canvas.height = down;

    sight = sightOf(view, lens(), width, height, places.length);
    drawScene(sight, view.distance, standing, arcs, isMuted, cut);
    names.write(standing, sight);
    report('drawn');
  };
  const camera = createCamera({
    surface: openedSurface,
    home: () => start().view,
    lens,
    size,
    changed,
  });

  // Its first call comes at once, and a new size empties the canvas, so it draws without waiting for a frame.
  new ResizeObserver(() => draw(performance.now())).observe(canvas);

  let builds = 0;
  const build = async () => {
    const number = ++builds;
    drawScene = undefined;
    // A loss while the pictures are decoded can take them too; the next build then has its own.
    const isOver = () => number < builds || gl.isContextLost();
    try {
      const [relief, river] = await Promise.all([decodeRelief(), decodeRiver()]);
      try {
        if (isOver()) return;
        drawScene = buildScene(gl, ground, { relief, river });
      } finally {
        relief.close();
        river.close();
      }
    } catch (error) {
      if (isOver()) return;
      // Chromium may notice only later that this was a loss; the map is then built again.
      console.error(error);
      return report('notAvailable');
    }
    draw(performance.now());
  };
  build();
  canvas.addEventListener('webglcontextrestored', build);

  const hide = () => report();
  canvas.addEventListener('webglcontextlost', hide);
  // A page that the browser keeps hears of the loss only when it is shown again.
  addEventListener('pagehide', hide);

  listen(canvas, camera, (at, reach) => {
    // A written name is larger than the points around it, which could be meant only by chance.
    const id = names.idAt(at) ?? (sight && nameAt(at, reach, standing, sight, openedSurface)?.id);
    if (id) choose(id);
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
