import reliefAvif from '../pictures/relief.avif';
import reliefWebp from '../pictures/relief.webp';
import riverAvif from '../pictures/river.avif';
import riverWebp from '../pictures/river.webp';
import { createCamera, type Camera } from './camera';
import { buildGround } from './ground';
import { readHeights } from './heights';
import { listen } from './input';
import { createSurface } from './surface';
import { createTerrain } from './terrain';
import { matrixOf, smallScreen, startLens, starts } from './view';

/** `failed` when the files did not arrive, `notAvailable` when the browser cannot draw the map. */
export type MapState = 'drawn' | 'failed' | 'notAvailable';

/** Asks up to five times, with longer and longer pauses, 6 seconds in all. */
async function load<Content>(address: string, read: (file: Response) => Promise<Content>): Promise<Content> {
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

async function loadPicture(avif: ImageMetadata, webp: ImageMetadata): Promise<ImageBitmap> {
  const read = async ({ src }: ImageMetadata) =>
    createImageBitmap(await load(src, (file) => file.blob()), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  return read(avif).catch(() => read(webp));
}

const loadFiles = () =>
  Promise.all([
    load('/data/heights.bin', readHeights),
    loadPicture(reliefAvif, reliefWebp),
    loadPicture(riverAvif, riverWebp),
  ]);

/**
 * Draws the valley on the canvas, again whenever the camera moves or the canvas changes its size, and reports the
 * first frame. Without a map there is no camera.
 */
export async function startMap(canvas: HTMLCanvasElement, report: (state: MapState) => void): Promise<Camera | undefined> {
  // Dense screens hide the steps at the edges by themselves.
  const gl = canvas.getContext('webgl2', { antialias: devicePixelRatio < 2 });
  if (!gl) return void report('notAvailable');

  const files = await loadFiles().catch(() => null);
  if (!files) return void report('failed');
  const [heights, relief, river] = files;

  const small = matchMedia(smallScreen);
  const ground = buildGround(heights, small.matches ? 2 : 1);
  let drawTerrain: ReturnType<typeof createTerrain>;
  try {
    drawTerrain = createTerrain(gl, ground, { relief, river });
  } catch (error) {
    console.error(error);
    return void report('notAvailable');
  }
  gl.enable(gl.DEPTH_TEST);

  const start = () => (small.matches ? starts.small : starts.wide);
  const lens = () => startLens(start().picture, canvas.clientWidth, canvas.clientHeight);
  let nextFrame = 0;
  const draw = (now: number) => {
    cancelAnimationFrame(nextFrame);
    nextFrame = 0;
    const { clientWidth: width, clientHeight: height } = canvas;
    // The density changes without a new size when the window goes to another screen.
    const density = Math.min(devicePixelRatio, 2);
    const [across, down] = [Math.round(width * density), Math.round(height * density)];
    // Setting a size empties the canvas, also when it is the same.
    if (canvas.width !== across) canvas.width = across;
    if (canvas.height !== down) canvas.height = down;

    const view = camera.viewAt(now);
    gl.viewport(0, 0, across, down);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    drawTerrain(matrixOf(view, lens(), width, height), view.distance);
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
  new ResizeObserver(() => {
    draw(performance.now());
    report('drawn');
  }).observe(canvas);

  listen(canvas, camera);
  return camera;
}
