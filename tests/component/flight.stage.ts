// Runs in the browser: the flight by itself on an empty page, down to a view that the test gives in place of the page.
import type { Arrival, End } from '../../src/flight/arrival';
import { fly } from '../../src/flight/fly';
import groundFile from '../../src/flight/ground.bin?url&no-inline';
import lightFile from '../../src/flight/light.avif?url&no-inline';
import type { Frame } from '../../src/hours/frame';
import startFile from '../../src/pictures/evening-1000.webp?url&no-inline';
import skyline from '../../src/pictures/hours/aosta.json';
import skylineFile from '../../src/pictures/hours/aosta.webp?url&no-inline';

/** The view of the page where the flight lands. */
export type View = Pick<Frame, 'pixelsPerDegree' | 'centre' | 'horizon'>;

async function load(file: string) {
  const answer = await fetch(file);
  if (!answer.ok) throw new Error(`${file}: ${answer.status}`);
  return answer;
}

async function pictureOf(file: string) {
  const picture = new Image();
  picture.src = file;
  await picture.decode();
  return picture;
}

const readGround = async () => {
  const packed = await load(groundFile);
  return new Response(packed.body!.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
};
const readLight = async () => createImageBitmap(await (await load(lightFile)).blob());

const frames = async (count: number) => {
  for (let i = 0; i < count; i++) await new Promise(requestAnimationFrame);
};

/** What ends a flight before it lands: `resized` is a new width, and `failed` comes from a ground that the flight cannot read. */
export type Interruption = Exclude<End, 'landed' | 'late'>;

/** How far the canvas is from the start picture on the grey page: the mean over all pixels, from 0 to 255. */
function differenceFrom(start: HTMLImageElement, canvas: HTMLCanvasElement) {
  const pixelsWith = (picture: HTMLImageElement | HTMLCanvasElement) => {
    const { x, y, width, height } = picture.getBoundingClientRect();
    const pen = new OffscreenCanvas(innerWidth, innerHeight).getContext('2d')!;
    pen.fillStyle = '#f5f5f7';
    pen.fillRect(0, 0, innerWidth, innerHeight);
    pen.imageSmoothingQuality = 'high';
    pen.drawImage(picture, x, y, width, height);
    return pen.getImageData(0, 0, innerWidth, innerHeight).data;
  };
  const [one, other] = [pixelsWith(start), pixelsWith(canvas)];
  return one.reduce((sum, value, at) => sum + Math.abs(value - other[at]!), 0) / one.length;
}

interface Asked {
  interruption?: Interruption;
  /** A second after the start the page becomes this much lower, as when the bars of a phone come, and has this view. */
  lower?: { by: number; view: View };
}

/** Flies to the view; what the flight leaves stays on the page. Tells what happened up to a few frames after its end. */
export async function flyTo(view: View, { interruption, lower }: Asked = {}) {
  const [ground, light, start, picture] = await Promise.all([
    interruption === 'failed' ? new ArrayBuffer(0) : readGround(),
    readLight(),
    pictureOf(startFile),
    pictureOf(skylineFile),
  ]);
  const [canvas, unused] = [document.createElement('canvas'), document.createElement('canvas')];
  start.style.cssText = 'position: absolute; top: 20vh; left: 2.5vw; width: 95vw';
  canvas.style.cssText = 'position: absolute; inset: 0; width: 100%; height: 100%';
  document.body.replaceChildren(start, canvas);

  const { innerWidth: width, innerHeight: height } = window;
  let frame: Frame = { ...view, width, height, picture, top: skyline.top, names: [] };
  let [drawn, begun, jump] = [0, 0, 0];
  /** The flight asks for the frame each time it draws. */
  const askedFrame = () => {
    drawn++;
    return frame;
  };
  const files = { ground, light };
  const ended = await new Promise<End>((resolve) => {
    const listeners: (() => void)[] = [];
    const arrival: Arrival = {
      files: Promise.resolve(files),
      shown: Promise.resolve(),
      isOver: false,
      onEnd: (listener) => void listeners.push(listener),
      async begin() {
        begun++;
        jump = differenceFrom(start, canvas);
        if (lower) {
          await new Promise((resolve) => setTimeout(resolve, 1000));
          canvas.style.height = `${height - lower.by}px`;
          frame = { ...frame, ...lower.view, height: height - lower.by };
        }
        await frames(2);
        if (interruption === 'tapped') arrival.end('tapped');
        if (interruption === 'lost') canvas.getContext('webgl2')!.getExtension('WEBGL_lose_context')!.loseContext();
      },
      end(how) {
        if (arrival.isOver) return;
        arrival.isOver = true;
        drawn = 0;
        listeners.forEach((listener) => listener());
        // Whoever comes when all is over leaves its canvas alone.
        fly(unused, start, askedFrame, arrival, files);
        resolve(how);
      },
    };
    fly(canvas, start, askedFrame, arrival, files);
    // Before the first picture, which takes long without a graphics card.
    if (interruption === 'resized') canvas.style.width = '50%';
  });
  await frames(5);
  return {
    ended,
    begun,
    /** Between the start picture and the first picture of the flight. */
    jump,
    drawnAfter: drawn,
    isFreed: canvas.getContext('webgl2')!.isContextLost(),
    // A canvas gives only one kind of context.
    leftUnused: !!unused.getContext('2d'),
  };
}

/** Shows the skyline picture alone, as the page draws it by day: from 35 to 325 degrees, its foot fading from -1 to -7. */
export async function showSkyline({ pixelsPerDegree, centre, horizon }: View) {
  const picture = await pictureOf(skylineFile);
  Object.assign(picture.style, {
    position: 'absolute',
    maxWidth: 'none',
    left: `${innerWidth / 2 + (35 - centre) * pixelsPerDegree}px`,
    top: `${horizon - skyline.top * pixelsPerDegree}px`,
    width: `${290 * pixelsPerDegree}px`,
    height: `${(skyline.top + 7) * pixelsPerDegree}px`,
    maskImage: `linear-gradient(#000 ${(100 * (skyline.top + 1)) / (skyline.top + 7)}%, #0000)`,
  });
  document.body.replaceChildren(picture);
}
