import reliefAvif from '../pictures/relief.avif';
import reliefWebp from '../pictures/relief.webp';
import riverAvif from '../pictures/river.avif';
import riverWebp from '../pictures/river.webp';
import { buildGround } from './ground';
import { readHeights } from './heights';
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

/** Draws the valley on the canvas, again whenever the canvas changes its size, and reports the first frame. */
export async function startMap(canvas: HTMLCanvasElement, report: (state: MapState) => void) {
  // Dense screens hide the steps at the edges by themselves.
  const gl = canvas.getContext('webgl2', { antialias: devicePixelRatio < 2 });
  if (!gl) return report('notAvailable');

  const files = await loadFiles().catch(() => null);
  if (!files) return report('failed');
  const [heights, relief, river] = files;

  const small = matchMedia(smallScreen);
  let drawTerrain: ReturnType<typeof createTerrain>;
  try {
    drawTerrain = createTerrain(gl, buildGround(heights, small.matches ? 2 : 1), { relief, river });
  } catch (error) {
    console.error(error);
    return report('notAvailable');
  }
  gl.enable(gl.DEPTH_TEST);

  const draw = () => {
    const { clientWidth: width, clientHeight: height } = canvas;
    const { view, picture } = small.matches ? starts.small : starts.wide;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    drawTerrain(matrixOf(view, startLens(picture, width, height), width, height), view.distance);
  };

  // Its first call comes at once, and a new size empties the canvas, so it draws without waiting for a frame.
  new ResizeObserver(() => {
    const density = Math.min(devicePixelRatio, 2);
    canvas.width = Math.round(canvas.clientWidth * density);
    canvas.height = Math.round(canvas.clientHeight * density);
    draw();
    report('drawn');
  }).observe(canvas);
}
