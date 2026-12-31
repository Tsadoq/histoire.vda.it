import reliefAvif from '../pictures/relief.avif';
import reliefWebp from '../pictures/relief.webp';
import { createCamera } from './camera';
import { keepContext } from './context';
import { buildGround } from './ground';
import { readHeights } from './heights';
import { listen, type Choose } from './input';
import { createSurface, type Surface } from './surface';
import { createTerrain } from './terrain';
import { smallScreen, startLens, starts as usualStarts, type Lens, type View } from './view';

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

/** The model that a page shows. */
interface Model {
  /** The address of the file of heights. */
  heights: string;
  /** The picture of the river as AVIF and WebP; without it there is no river. */
  river?: readonly [ImageMetadata, ImageMetadata];
  /** Which cells the ground of a small screen is built from, in both directions: 2 takes every second one. */
  stepOnPhones: number;
}

const loadFiles = ({ heights, river }: Model) =>
  Promise.all([load(heights, readHeights), loadPicture(reliefAvif, reliefWebp), river && loadPicture(...river)]);

/** Prepares the canvas and loads the model. Without WebGL or the files it reports that and returns nothing. */
export async function loadValley(canvas: HTMLCanvasElement, report: (state?: MapState) => void, model: Model) {
  // Dense screens hide the steps at the edges by themselves.
  const gl = canvas.getContext('webgl2', { antialias: devicePixelRatio < 2 });
  if (!gl) return void report('notAvailable');

  // From the start, because the context can also be lost, or the page left, while the files load.
  keepContext(canvas, gl);

  const files = await loadFiles(model).catch(() => null);
  if (!files) return void report('failed');
  const [heights, decodeRelief, decodeRiver] = files;

  const small = matchMedia(smallScreen);
  const ground = buildGround(heights, small.matches ? model.stepOnPhones : 1);
  const surface = createSurface(heights, ground.walls);
  return { canvas, gl, report, decodeRelief, decodeRiver, small, heights, ground, surface };
}

type Valley = NonNullable<Awaited<ReturnType<typeof loadValley>>>;

/** What a page adds to the valley. */
interface Page {
  /** The ground that the camera stays above. */
  surface: Surface;
  /** The views of the whole valley with which the page opens, in place of the usual ones. */
  starts?: typeof usualStarts;
  /** The flat top of the clouds as drawn in this frame, in map units; `undefined` where there are none. */
  cloudTop?(): number | undefined;
  /**
   * Asked before each frame of a picture that moves by itself. `density` is the most pixels of the canvas for each CSS
   * pixel, from then on; a frame that rests is not drawn. `mayRest` is false when something else is new too: that frame
   * is drawn whatever the answer.
   */
  pace?(now: number, mayRest: boolean): { density: number; isResting: boolean };
  /**
   * Puts what the page draws on the graphics card, and returns the function that draws a frame, with the terrain. The
   * browser can drop it all; then this runs again, so what is not put there from here does not come back. A frame that
   * returns a number moves by itself: another one follows after so many milliseconds, also when nothing is `changed`.
   */
  build(
    gl: WebGL2RenderingContext,
    drawTerrain: ReturnType<typeof createTerrain>,
  ): (view: View, lens: Lens, width: number, height: number) => number | void;
  /** Called when the visitor clicks or taps. */
  choose: Choose;
}

/**
 * Draws the valley on the canvas, again whenever the camera moves, the canvas changes its size, the browser had dropped
 * the map or `changed` is called, and reports each frame; from a loss until the next frame it reports `undefined`, as if
 * the map were not drawn yet.
 */
export function showValley({ canvas, gl, report, decodeRelief, decodeRiver, small, ground }: Valley, page: Page) {
  let drawPage: ReturnType<Page['build']> | undefined;

  const starts = page.starts ?? usualStarts;
  const start = () => (small.matches ? starts.small : starts.wide);
  const size = () => ({ width: canvas.clientWidth, height: canvas.clientHeight });
  const lens = () => startLens(start().picture, canvas.clientWidth, canvas.clientHeight);
  let nextFrame = 0;
  /** Whether anything is new since the last frame, besides what moves by itself. */
  let isNew = true;
  /** The milliseconds between two frames of a picture that moves by itself, and when the next one is due. */
  let pause: number | void;
  let due = 0;
  let mostDense = 2;
  const askForFrame = () => {
    nextFrame ||= requestAnimationFrame(draw);
  };
  const changed = () => {
    isNew = true;
    askForFrame();
  };
  const drawNow = () => {
    isNew = true;
    draw(performance.now());
  };
  const draw = (now: number) => {
    cancelAnimationFrame(nextFrame);
    nextFrame = 0;
    // A fast screen offers more frames than are due. They do not come evenly, so one may be a little early.
    if (!isNew && now < due - 2) return askForFrame();
    const mayRest = !isNew;
    isNew = false;
    // The camera also moves on while there is nothing to draw on.
    const view = camera.viewAt(now);
    if (!drawPage || gl.isContextLost()) return;
    if (pause) {
      // One that came late does not move the others, or a screen of 100 Hz would show only every second one.
      due = Math.max(now, Math.min(now, due) + pause);
      const answer = page.pace?.(now, mayRest);
      if (answer) mostDense = answer.density;
      if (answer?.isResting && mayRest) return askForFrame();
    }

    const { width, height } = size();
    // The density changes without a new size when the window goes to another screen.
    const density = Math.min(devicePixelRatio, mostDense);
    const [across, down] = [Math.round(width * density), Math.round(height * density)];
    // Setting a size empties the canvas, also when it is the same.
    if (canvas.width !== across) canvas.width = across;
    if (canvas.height !== down) canvas.height = down;

    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    pause = drawPage(view, lens(), width, height);
    if (pause) askForFrame();
    report('drawn');
  };
  const camera = createCamera({
    surface: page.surface,
    cloudTop: page.cloudTop,
    home: () => start().view,
    lens,
    size,
    changed,
  });

  // Its first call comes at once, and a new size empties the canvas, so it draws without waiting for a frame.
  new ResizeObserver(drawNow).observe(canvas);

  let builds = 0;
  const build = async () => {
    const number = ++builds;
    drawPage = undefined;
    // A loss while the pictures are decoded can take them too; the next build then has its own.
    const isOver = () => number < builds || gl.isContextLost();
    try {
      const [relief, river] = await Promise.all([decodeRelief(), decodeRiver?.()]);
      try {
        if (isOver()) return;
        gl.enable(gl.DEPTH_TEST);
        drawPage = page.build(gl, createTerrain(gl, ground, { relief, river }));
      } finally {
        relief.close();
        river?.close();
      }
    } catch (error) {
      if (isOver()) return;
      // Chromium may notice only later that this was a loss; the map is then built again.
      console.error(error);
      return report('notAvailable');
    }
    drawNow();
  };
  build();
  canvas.addEventListener('webglcontextrestored', build);

  const hide = () => report();
  canvas.addEventListener('webglcontextlost', hide);
  // A page that the browser keeps hears of the loss only when it is shown again.
  addEventListener('pagehide', hide);

  listen(canvas, camera, page.choose);
  return { camera, lens, size, changed };
}
