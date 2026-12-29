import reliefAvif from '../pictures/relief.avif';
import reliefWebp from '../pictures/relief.webp';
import riverAvif from '../pictures/river.avif';
import riverWebp from '../pictures/river.webp';
import { createCamera, type Camera } from './camera';
import { keepContext } from './context';
import { buildGround, type Ground } from './ground';
import { readHeights } from './heights';
import { listen } from './input';
import { createSurface } from './surface';
import { createTerrain, type Pictures } from './terrain';
import { matrixOf, smallScreen, startLens, starts, type Lens, type View } from './view';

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

/**
 * Puts everything that the map shows on the graphics card, and returns the function that draws it. The browser can drop
 * it all; then this runs again, so what is not put there from here does not come back.
 */
function buildScene(gl: WebGL2RenderingContext, ground: Ground, pictures: Pictures) {
  const drawTerrain = createTerrain(gl, ground, pictures);
  gl.enable(gl.DEPTH_TEST);

  return (view: View, lens: Lens, width: number, height: number) => {
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    drawTerrain(matrixOf(view, lens, width, height), view.distance);
  };
}

/**
 * Draws the valley on the canvas, again whenever the camera moves, the canvas changes its size or the browser had
 * dropped the map, and reports each frame; from a loss until the next frame it reports `undefined`, as if the map were
 * not drawn yet. Without WebGL or the files there is no camera.
 */
export async function startMap(canvas: HTMLCanvasElement, report: (state?: MapState) => void): Promise<Camera | undefined> {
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
  let drawScene: ReturnType<typeof buildScene> | undefined;

  const start = () => (small.matches ? starts.small : starts.wide);
  const lens = () => startLens(start().picture, canvas.clientWidth, canvas.clientHeight);
  let nextFrame = 0;
  const draw = (now: number) => {
    cancelAnimationFrame(nextFrame);
    nextFrame = 0;
    // The camera also moves on while there is nothing to draw on.
    const view = camera.viewAt(now);
    if (!drawScene || gl.isContextLost()) return;
    const { clientWidth: width, clientHeight: height } = canvas;
    // The density changes without a new size when the window goes to another screen.
    const density = Math.min(devicePixelRatio, 2);
    const [across, down] = [Math.round(width * density), Math.round(height * density)];
    // Setting a size empties the canvas, also when it is the same.
    if (canvas.width !== across) canvas.width = across;
    if (canvas.height !== down) canvas.height = down;

    drawScene(view, lens(), width, height);
    report('drawn');
  };
  const camera = createCamera({
    surface: createSurface(heights, ground.walls),
    home: () => start().view,
    lens,
    changed: () => {
      nextFrame ||= requestAnimationFrame(draw);
    },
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

  listen(canvas, camera);
  return camera;
}
