// Flies from the start picture down to the view with which the page opens.
import type { Fly } from './arrival';
import { buildGround } from './ground';
import { flightPath } from './path';
import { createScene } from './scene';

/** In milliseconds. */
const duration = 4000;

export const fly: Fly = (canvas, start, frame, arrival, files) => {
  let hasLanded = false;

  /** Puts everything on the graphics card, and returns the function that draws the flight at a time from 0 to 1. */
  const prepare = async () => {
    if (arrival.isOver) return;
    const gl = canvas.getContext('webgl2', { antialias: true, powerPreference: 'high-performance' });
    if (!gl) return arrival.end('failed');

    const width = canvas.clientWidth;
    // Not at a new height, which the page takes whenever the bars of a phone come or go.
    const observer = new ResizeObserver(() => {
      if (canvas.clientWidth !== width) arrival.end('resized');
    });
    observer.observe(canvas);
    canvas.addEventListener('webglcontextlost', () => arrival.end('lost'));
    arrival.onEnd(() => {
      observer.disconnect();
      // After a landing the last picture stays, for the page to fade it out.
      if (!hasLanded) gl.getExtension('WEBGL_lose_context')?.loseContext();
    });
    const { picture, top } = frame();
    if (gl.getParameter(gl.MAX_TEXTURE_SIZE) < picture.naturalWidth) return arrival.end('failed');

    const [ground, sky, evening] = await Promise.all([
      buildGround(files.ground),
      createImageBitmap(picture, { premultiplyAlpha: 'premultiply' }),
      start.decode().then(() => createImageBitmap(start, { premultiplyAlpha: 'premultiply' })),
    ]);
    if (arrival.isOver) return;

    let density = Math.min(devicePixelRatio, 2);
    const draw = createScene(gl, ground, { light: files.light, sky, start: evening }, top);
    const show = (time: number) => {
      const height = canvas.clientHeight;
      const [columns, rows] = [Math.round(width * density), Math.round(height * density)];
      // Setting a size empties the canvas, also when it is the same.
      if (canvas.width !== columns) canvas.width = columns;
      if (canvas.height !== rows) canvas.height = rows;
      // Measured each time: when the preparation begins, the start picture may not have its place yet.
      const outer = canvas.getBoundingClientRect();
      const { x, y, width: across, height: down } = start.getBoundingClientRect();
      const from = { x: x - outer.x, y: y - outer.y, width: across, height: down };
      // Asked again for every frame, since the page sets its scale anew when its panel or the window changes height.
      draw(flightPath(from, frame(), width)(time), width, height);
    };

    // The first drawing of each stage takes long, so all of them happen here, before anything moves.
    for (const time of [1, 0.75, 0.5, 0]) show(time);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    // Nothing covers the start picture until the flight begins.
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    /** Fewer pixels, down to one for each CSS pixel. */
    const coarsen = () => {
      if (density > 1) density = Math.max(1, density * 0.7);
    };
    return { show, coarsen };
  };

  const takeOff = async () => {
    const prepared = await prepare();
    await arrival.shown;
    if (!prepared || arrival.isOver) return;
    const { show, coarsen } = prepared;

    let [time, before, frames, late] = [0, 0, 0, 0];
    while (time < 1) {
      // Awaited, so that an error in any picture reaches the `catch` below.
      const now = await new Promise(requestAnimationFrame);
      if (arrival.isOver) return;
      // The first picture stands until the browser has surely shown it.
      if (frames > 2) {
        const gap = now - before;
        // A late frame must not make the flight jump, and a slow device gets fewer pixels, not fewer frames.
        time = Math.min(1, time + Math.min(gap, 50) / duration);
        if (gap > 22 && frames > 5 && ++late > 5) {
          late = 0;
          coarsen();
        }
      }
      show(time);
      if (!frames) arrival.begin();
      // From here on the canvas lets the sky of the page through.
      if (time > 0.3) start.style.visibility = 'hidden';
      before = now;
      frames++;
    }
    hasLanded = true;
    arrival.end('landed');
  };

  takeOff().catch((error) => {
    if (arrival.isOver) return;
    console.error(error);
    arrival.end('failed');
  });
};
