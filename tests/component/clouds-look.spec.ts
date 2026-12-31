import { test } from '@playwright/test';
import type * as CloudsModule from '../../src/clouds/clouds';
import type * as PointsModule from '../../src/map/points';
import type * as StartModule from '../../src/map/start';
import type * as TerrainModule from '../../src/map/terrain';
import type * as ViewModule from '../../src/map/view';
import { expect, patience } from './map';
import { openForMap } from './map-alone';

// With two pixels for each CSS pixel the map smooths no edges, so each pixel shows ground of one height.
test.use({ viewport: { width: 500, height: 320 }, deviceScaleFactor: 2 });

const usual = { azimuth: 0, right: 0, down: 0 };
/** The whole region, from so far that each pixel looks straight down. */
const fromAbove = { ...usual, x: 500, y: 323, height: 0, distance: 10_000, pitch: Math.PI / 2, focal: 4600 };
/** From outside the region, whose walls face the camera. */
const atBorder = { ...usual, x: 800, y: 500, height: 0, distance: 420, azimuth: 0.2, pitch: 0.5, focal: 480 };
const lowAndClose = { ...usual, x: 470, y: 270, height: 0, distance: 70, azimuth: 0.3, pitch: 0.28, focal: 480 };

test('the clouds cover the ground under them and nothing above, and move without moving their edge', async ({ page }) => {
  test.setTimeout(6 * patience);
  await openForMap(page);

  const { pictures, low, border, moved } = await page.evaluate(
    async ({ tops, sideTop, fromAbove, atBorder, lowAndClose }) => {
      const load = <Module>(path: string): Promise<Module> => import(`/modules/${path}`);
      const { prepareClouds, createClouds } = await load<typeof CloudsModule>('clouds/clouds');
      const { loadValley, showValley } = await load<typeof StartModule>('map/start');
      const { buildProgram, createShape, createTerrain } = await load<typeof TerrainModule>('map/terrain');
      const { sightOf } = await load<typeof PointsModule>('map/points');
      const { metre } = await load<typeof ViewModule>('map/view');

      const plain = (grey: number) => createImageBitmap(new ImageData(new Uint8ClampedArray([grey, grey, grey, 255]), 1, 1));
      const [black, white] = [await plain(0), await plain(255)];
      type View = typeof fromAbove;
      type Clouds = Parameters<ReturnType<typeof createClouds>>[0];

      const { drawLook, drawGround, drawMetres } = await new Promise<{
        drawLook(relief: 'black' | 'white', clouds: Clouds, view: View): Uint8Array;
        drawGround(view: View): Uint8Array;
        drawMetres(view: View): Float32Array;
      }>((resolve, reject) => {
        const report = (state?: string) => state !== 'drawn' && reject(new Error(`The map is ${state}.`));
        const model = { heights: '/data/raised-heights.bin', stepOnPhones: 1 };
        loadValley(document.querySelector('canvas')!, report, model).then((valley) => {
          if (!valley) return;
          const { ground, heights, surface } = valley;
          const shapes = prepareClouds(heights, ground);
          showValley(valley, {
            surface,
            choose() {},
            build(gl) {
              const grounds = { black: createTerrain(gl, ground, { relief: black }), white: createTerrain(gl, ground, { relief: white }) };
              const drawClouds = createClouds(gl, shapes);

              // The same ground once more, with its height as the colour.
              const program = buildProgram(
                gl,
                `#version 300 es
                in vec3 corner;
                uniform mat4 matrix;
                out float up;
                void main() {
                  up = corner.y;
                  gl_Position = matrix * vec4(corner, 1.);
                }`,
                `#version 300 es
                precision highp float;
                in float up;
                out vec4 colour;
                void main() {
                  float metres = floor(up / ${metre});
                  colour = vec4(floor(metres / 256.) / 255., mod(metres, 256.) / 255., 1., 1.);
                }`,
              );
              const shape = createShape(gl, program, ground.corners, 3);
              gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
              gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ground.triangles, gl.STATIC_DRAW);
              gl.bindVertexArray(null);

              return (_view, _lens, width, height) => {
                const picture = (view: View, draw: (sight: PointsModule.Sight) => void) => {
                  const lens = { focal: view.focal, x: width / 2, y: height / 2 };
                  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
                  draw(sightOf(view, lens, width, height, 1));
                  const pixels = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
                  gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
                  return pixels;
                };
                resolve({
                  drawLook: (relief, clouds, view) =>
                    picture(view, (sight) => {
                      grounds[relief](sight.matrix, view.distance, false, undefined, false);
                      drawClouds(clouds, sight);
                    }),
                  drawGround: (view) =>
                    picture(view, ({ matrix }) => grounds.white(matrix, view.distance, false, undefined, false)),
                  drawMetres(view) {
                    const pixels = picture(view, ({ matrix }) => {
                      gl.useProgram(program);
                      gl.uniformMatrix4fv(gl.getUniformLocation(program, 'matrix'), false, matrix);
                      gl.bindVertexArray(shape);
                      gl.drawElements(gl.TRIANGLES, ground.triangles.length, gl.UNSIGNED_INT, 0);
                      gl.bindVertexArray(null);
                    });
                    return Float32Array.from({ length: pixels.length / 4 }, (_, at) =>
                      pixels[at * 4 + 2] ? pixels[at * 4]! * 256 + pixels[at * 4 + 1]! : NaN,
                    );
                  },
                });
              };
            },
          });
        }, reject);
      });

      const look = (top: number, drift: number, view: View, layers = 6) => {
        const onBlack = drawLook('black', { top, layers, drift }, view);
        // Many turns later, a moment before the clouds are again as they were: they must look the same.
        const onWhite = drawLook('white', { top, layers, drift: drift + 99_999.999999 }, view);
        return {
          onBlack,
          /** How much of the ground the clouds hide, from 0 to 1. */
          cover: (at: number) => 1 - (onWhite[at * 4 + 1]! - onBlack[at * 4 + 1]!) / 255,
          isRed: (at: number) => [onBlack, onWhite].some((pixels) => pixels[at * 4]! - pixels[at * 4 + 1]! > 20),
        };
      };
      type Look = ReturnType<typeof look>;

      const across = document.querySelector('canvas')!.width;
      /** Whether some pixel at most so far away, in both directions, has a height that passes. */
      const isNear = (metres: Float32Array, at: number, reach: number, passes: (height: number) => boolean) => {
        for (let down = -reach; down <= reach; down++) {
          for (let right = -reach; right <= reach; right++) if (passes(metres[at + down * across + right] ?? NaN)) return true;
        }
        return false;
      };
      const count = (metres: Float32Array, top: number, { cover, isRed }: Look, depth: number, shore: number) => {
        const found = { above: 0, under: 0, covered: 0, open: 0, thin: 0, red: 0 };
        metres.forEach((height, at) => {
          if (isRed(at)) found.red++;
          const isWrong = height > top ? cover(at) > 0.01 : height < top - depth && cover(at) < 0.98;
          if (height > top) found.above++;
          if (height < top - depth) found.under++;
          // At the border of the region the pixel may show the wall below it.
          if (!isWrong || isNear(metres, at, 1, Number.isNaN)) return;
          if (height > top) found.covered++;
          else if (!shore || !isNear(metres, at, shore, (near) => !(near < top - 60))) found[cover(at) < 0.5 ? 'open' : 'thin']++;
        });
        return found;
      };

      const metresFromAbove = drawMetres(fromAbove);
      const looks = tops.map((top) => look(top, 0, fromAbove));
      const pictures = tops.map((top, i) => ({ top, ...count(metresFromAbove, top, looks[i]!, 50, 0) }));

      const lowView = { ...lowAndClose, height: sideTop * metre };
      const low = count(drawMetres(lowView), sideTop, look(sideTop, 0.25, lowView), 100, 10);

      const borderView = { ...atBorder, height: sideTop * metre };
      const borderMetres = drawMetres(borderView);
      const single = look(sideTop, 0, borderView, 1);
      const bare = drawGround(borderView);
      const isWall = (pixels: Uint8Array) => (height: number, at: number) => Number.isNaN(height) && !!pixels[at * 4 + 3];
      const border = {
        ...count(borderMetres, sideTop, single, 100, 10),
        walls: borderMetres.filter(isWall(single.onBlack)).length,
        bareWalls: borderMetres.filter(isWall(bare)).length,
      };

      const [before, after] = [looks[tops.indexOf(1500)]!, look(1500, 0.25, fromAbove)];
      const differ = (at: number, part: number) => Math.abs(before.onBlack[at * 4 + part]! - after.onBlack[at * 4 + part]!);
      const moved = { under: 0, otherClouds: 0, shore: 0, otherShore: 0, otherOutline: 0 };
      metresFromAbove.forEach((height, at) => {
        // Where nothing is drawn, the canvas is transparent.
        if (differ(at, 3)) moved.otherOutline++;
        if (height < 1400) {
          moved.under++;
          if (differ(at, 1) > 4) moved.otherClouds++;
        } else if (height > 1450) {
          moved.shore++;
          if (Math.abs(before.cover(at) - after.cover(at)) > 0.05) moved.otherShore++;
        }
      });
      return { pictures, low, border, moved };
    },
    { tops: [300, 600, 1500, 2700, 4000, 4800], sideTop: 2700, fromAbove, atBorder, lowAndClose },
  );

  await test.step('they cover the ground, seen from straight above', () => {
    for (const { top, above, under, thin, ...wrong } of pictures) {
      if (top < 4800) expect.soft(above, `pixels of ground above ${top} m`).toBeGreaterThan(500);
      if (top > 300) expect.soft(under, `pixels of ground more than 50 m under ${top} m`).toBeGreaterThan(5000);
      expect.soft(wrong, `wrong pixels at ${top} m`).toEqual({ covered: 0, open: 0, red: 0 });
      // The clouds read the heights between the cells a little differently than the ground is drawn.
      expect.soft(thin, `pixels at ${top} m where the ground shines through, or where the clouds look different after many turns`).toBeLessThanOrEqual(under / 1000);
    }
  });

  await test.step('they cover the ground, seen from low and close', () => {
    const { above, under, covered, open, thin, red } = low;
    expect.soft(Math.min(above, under), 'pixels of ground above and far under the clouds').toBeGreaterThan(10_000);
    expect.soft(covered + open + thin, 'wrong pixels').toBeLessThanOrEqual(10);
    expect.soft(red, 'red pixels').toBe(0);
  });

  await test.step('one layer covers the ground too, and the walls of the clouds take the place of those of the ground', () => {
    const { under, open, thin, walls, bareWalls } = border;
    expect.soft(under, 'pixels of ground far under the clouds').toBeGreaterThan(10_000);
    // At the edge of the ground single pixels of it shine through the walls, more of them without a graphics card.
    expect.soft(open + thin, 'pixels where that ground shows').toBeLessThanOrEqual(under / 100);
    expect.soft(walls, 'pixels of the walls of the clouds').toBeGreaterThan(10_000);
    expect.soft(bareWalls, 'pixels of the walls of the ground').toBe(0);
  });

  await test.step('they move without moving their edge', () => {
    expect.soft(moved.otherClouds / moved.under, 'share of the clouds that looks different later').toBeGreaterThan(0.05);
    expect.soft(moved.shore, 'pixels of ground at and above the edge').toBeGreaterThan(1000);
    expect.soft(moved.otherShore, 'pixels of that ground that are covered differently later').toBe(0);
    expect.soft(moved.otherOutline, 'pixels of the outline that are different later').toBe(0);
  });
});
