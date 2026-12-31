import { mapSize, type Ground } from '../map/ground';
import type { Heights } from '../map/heights';
import type { Sight } from '../map/points';
import { buildProgram, createShape } from '../map/terrain';
import { metre } from '../map/view';

/** A sea of clouds that fills the region up to one height. */
interface Clouds {
  /** The cloud top, in metres above the sea. */
  top: number;
  /** How many flat layers are drawn above each other; fewer cost less and look flatter from close by. */
  layers: number;
  /** How far the clouds have moved; at each whole number they are again as at 0. */
  drift: number;
}

/** From the cloud top down to the lowest layer, in map units. */
const depth = 260 * metre;

/** Side of the picture of the puffs, in pixels; it repeats without a seam. */
const side = 256;

/** Round puffs of four sizes: their height, and its slope to the east and to the south. */
function drawPuffs(): Uint8Array {
  // Not `Math.random`, so that the clouds look the same on each visit.
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const heights = new Float32Array(side * side);
  for (const [cells, weight] of [[4, 0.58], [9, 0.29], [19, 0.1], [41, 0.03]] as const) {
    const middles = Float32Array.from({ length: cells * cells * 2 }, random);
    for (let at = 0; at < heights.length; at++) {
      const [x, y] = [((at % side) / side) * cells, (Math.floor(at / side) / side) * cells];
      // Each puff is highest in its middle, and melts together with the next one where both middles are as far.
      let sum = 0;
      for (let row = Math.floor(y) - 1; row <= y + 1; row++) {
        for (let column = Math.floor(x) - 1; column <= x + 1; column++) {
          const cell = (((row + cells) % cells) * cells + ((column + cells) % cells)) * 2;
          const away = (column + middles[cell]! - x) ** 2 + (row + middles[cell + 1]! - y) ** 2;
          sum += Math.exp(-5 * away);
        }
      }
      heights[at]! += weight * Math.min(1.3, 1 + Math.log(sum) / 5);
    }
  }

  const low = heights.reduce((a, b) => Math.min(a, b));
  const high = heights.reduce((a, b) => Math.max(a, b));
  const heightAt = (x: number, y: number) => (heights[(y & (side - 1)) * side + (x & (side - 1))]! - low) / (high - low);
  const slope = (difference: number) => 127.5 + difference * 127.5 * 8;
  const puffs = new Uint8Array(heights.length * 4);
  for (let at = 0; at < heights.length; at++) {
    const [x, y] = [at % side, Math.floor(at / side)];
    puffs[at * 4] = heightAt(x, y) * 255;
    puffs[at * 4 + 1] = slope(heightAt(x + 1, y) - heightAt(x - 1, y));
    puffs[at * 4 + 2] = slope(heightAt(x, y + 1) - heightAt(x, y - 1));
  }
  return puffs;
}

/** The region as one flat layer, x and z, with the edge of the ground but only two triangles for each piece of a row. */
function buildLayer({ columns, rows, metres }: Heights): Float32Array {
  const layer: number[] = [];
  const add = (...corners: (readonly [column: number, row: number])[]) => {
    for (const [column, row] of corners) {
      layer.push((column / (columns - 1)) * mapSize.width, (row / (rows - 1)) * mapSize.height);
    }
  };
  for (let row = 0; row < rows - 1; row++) {
    let start = -1;
    for (let column = 0; column < columns; column++) {
      const corners = ([[column, row], [column, row + 1], [column + 1, row + 1], [column + 1, row]] as const).filter(
        ([c, r]) => c < columns && metres[r * columns + c],
      );
      if (corners.length === 4) {
        if (start < 0) start = column;
        continue;
      }
      if (start >= 0) add([start, row], [start, row + 1], [column, row + 1], [start, row], [column, row + 1], [column, row]);
      start = -1;
      if (corners.length === 3) add(...corners);
    }
  }
  return new Float32Array(layer);
}

const layerVertexShader = `#version 300 es
in vec2 corner;
uniform mat4 matrix;
uniform float top, layers;
out vec2 place;
flat out float under;
void main() {
  place = corner;
  // The lowest layer comes first and the one at the cloud top last, so that each lies over those before.
  under = ${depth} * (1. - float(gl_InstanceID) / max(layers - 1., 1.)) * step(1.5, layers);
  gl_Position = matrix * vec4(corner.x, top - under, corner.y, 1.);
}`;

const layerFragmentShader = `#version 300 es
precision highp float;
in vec2 place;
flat in float under;
uniform sampler2D ground, puffs;
uniform vec3 eye;
uniform float top, layers, drift;
out vec4 colour;

// How high the cloud top lies above the ground, and above the highest ground of the surroundings.
vec2 above(vec2 place) {
  vec2 cells = vec2(textureSize(ground, 0));
  return top - texture(ground, (place / vec2(${mapSize.width}., ${mapSize.height}) * (cells - 1.) + .5) / cells).rg;
}

// Height and slope of puffs that repeat after so many map units, turned so that no two sizes line up. They drift by
// whole repeats, or they would jump when the drift starts again.
vec3 puff(vec2 place, float size, vec2 turn, vec2 way) {
  mat2 turned = mat2(turn, -turn.y, turn.x);
  vec3 at = texture(puffs, turned * place / size + drift * way, 2.1).rgb;
  return vec3(at.r, (at.gb - .5) * turned * ${side / 8}. / size);
}

// How low the clouds lie below their top, from 0 to 1, with the slope of their height.
vec3 clouds(vec2 place, float fine) {
  vec3 large = puff(place, 410., vec2(.8, .6), vec2(5., 1.));
  // The large puffs push the smaller ones aside, which hides that these repeat.
  place += large.yz * 220.;
  vec3 middle = puff(place, 127., vec2(.28, -.96), vec2(-7., 9.));
  vec3 small = puff(place, 37., vec2(-.6, .8), vec2(31., 17.));
  vec3 shape = large * vec3(.5, vec2(1.)) + middle * vec3(.34, vec2(.55 * fine)) + small * vec3(.16, vec2(.13 * fine));
  return vec3(clamp((.72 - shape.x) * 2.4, 0., 1.), shape.yz);
}

void main() {
  float thick = above(place).r - under;
  float gap = ${depth} / max(layers - 1., 1.);
  // Where the eye goes for each step down, and where it meets the cloud top: the same for all layers behind a pixel.
  vec2 way = (place - eye.xz) / (eye.y - top + under);
  vec2 entry = place - way * under;
  float room = above(entry).g;
  // Towards the shore the clouds fill up to their top, so that it stays where it is while they move; also where the eye
  // meets the ground before the lowest layer, or the ground would show between two layers.
  float free = min(room, min(above(entry + way * ${depth / 2}).g, above(entry + way * ${depth}).g));
  // Seen almost from the side they are full too, because the eye would look through several puffs.
  float filled = ${depth} * smoothstep(${depth * 0.4}, ${depth * 3}, free) * smoothstep(9., 3., length(way));
  // From afar small puffs would look like creased paper.
  float fine = mix(1., .45, smoothstep(.1, .8, length(fwidth(entry))));
  float low = filled * clouds(place, fine).x;
  // The eye meets the clouds a little before or after this layer; taken there, their shape is the same on every layer.
  vec3 shape = clouds(place + way * clamp(low - under, -gap, gap), fine);
  low = filled * shape.x;
  // A single layer has nothing under its holes, so it has none.
  float alpha = (layers < 1.5 ? 1. : smoothstep(-1.5 * gap, 0., under - low)) * smoothstep(0., ${50 * metre}, thick);
  float open = mix(.4, 1., smoothstep(0., ${depth * 2}, room));
  float light = dot(normalize(vec3(-shape.y * open * 12., 1., -shape.z * open * 12.)), normalize(vec3(-.55, .75, -.45)));
  float bright = smoothstep(.15, .95, light) * (1. - .35 * shape.x * open);
  colour = vec4(mix(vec3(.83, .862, .90), vec3(1.), bright), 1.) * alpha;
}`;

const wallVertexShader = `#version 300 es
// x and z, the height of the ground, below 0 at the foot, and how much the wall is turned to the light.
in vec4 corner;
uniform mat4 matrix;
uniform float top;
out float up, ground, turned;
void main() {
  ground = abs(corner.z);
  up = corner.z < 0. ? -4. : max(ground, top);
  turned = corner.w;
  gl_Position = matrix * vec4(corner.x, up, corner.y, 1.);
}`;

const wallFragmentShader = `#version 300 es
precision highp float;
in float up, ground, turned;
uniform float top;
out vec4 colour;
void main() {
  float edge = max(ground, top);
  if (up > edge) discard;
  float grey = mix(.965, .875, pow(clamp((edge - up) / (edge + 4.), 0., 1.), .8)) + .025 * turned;
  colour = vec4(vec3(.985, 1., 1.015) * grey, 1.);
}`;

/** The walls of the ground, four numbers for each corner as the shader reads them, so that they can reach the cloud top. */
function buildWalls({ columns, rows, metres }: Heights, { walls }: Ground): Float32Array {
  /** How much the edge of the region is turned to the west, from -1 to 1, over some kilometres so that it has no steps. */
  const turnedAt = (x: number, z: number) => {
    const column = Math.round((x / mapSize.width) * (columns - 1));
    const row = Math.round((z / mapSize.height) * (rows - 1));
    let [east, south] = [0, 0];
    for (let down = -7; down <= 7; down++) {
      for (let right = -7; right <= 7; right++) {
        if (column + right < 0 || column + right >= columns || !metres[(row + down) * columns + column + right]) continue;
        east += right;
        south += down;
      }
    }
    return east / (Math.hypot(east, south) || 1);
  };
  const corners = new Float32Array((walls.length / 3) * 4);
  for (let at = 0; at < walls.length / 3; at++) {
    // Two triangles make a piece of the wall: corners 0, 1 and 4 stand at its one end, whose ground is 0, the others at
    // its other end, whose ground is 2.
    const upper = at - (at % 6) + ([0, 1, 4].includes(at % 6) ? 0 : 2);
    const [x, up, z] = [walls[at * 3]!, walls[at * 3 + 1]!, walls[at * 3 + 2]!];
    corners.set([x, z, walls[upper * 3 + 1]! * (up < 0 ? -1 : 1), turnedAt(x, z)], at * 4);
  }
  return corners;
}

/** For each cell the height of the ground and the highest one of the surroundings, both in map units. */
function buildUnits({ columns, metres }: Heights): Float32Array {
  /** The highest or the mean value of the cells around each one, along rows and then along columns. */
  const spread = (values: Float32Array, reach: number, isMean: boolean) => {
    for (const way of [1, columns]) {
      const from = values;
      values = from.map((value, cell) => {
        let sum = 0;
        for (let step = -reach; step <= reach; step++) {
          const near = from[cell + step * way] || value;
          sum = isMean ? sum + near / (2 * reach + 1) : Math.max(sum, near);
        }
        return sum;
      });
    }
    return values;
  };
  const own = Float32Array.from(metres, (height) => height * metre);
  // Outside the region the height goes on, or the clouds would grow thicker towards the edge.
  const beyond = spread(own, 1, false);
  const highest = spread(spread(spread(own, 5, false), 7, true), 7, true);
  const units = new Float32Array(own.length * 2);
  own.forEach((height, cell) => units.set([height || beyond[cell]!, highest[cell]!], cell * 2));
  return units;
}

/**
 * Works out the shapes and pictures of the clouds. It takes some time, so it is done once and not again when the browser
 * has dropped what is on the graphics card.
 */
export function prepareClouds(heights: Heights, ground: Ground) {
  return {
    layer: buildLayer(heights),
    walls: buildWalls(heights, ground),
    units: buildUnits(heights),
    columns: heights.columns,
    rows: heights.rows,
    puffs: drawPuffs(),
  };
}

/** Puts all that the clouds need on the graphics card, and returns the function that draws them over the terrain. */
export function createClouds(gl: WebGL2RenderingContext, shapes: ReturnType<typeof prepareClouds>) {
  const wallProgram = buildProgram(gl, wallVertexShader, wallFragmentShader);
  const walls = createShape(gl, wallProgram, shapes.walls, 4);
  const [wallMatrixAt, wallTopAt] = [gl.getUniformLocation(wallProgram, 'matrix'), gl.getUniformLocation(wallProgram, 'top')];

  const program = buildProgram(gl, layerVertexShader, layerFragmentShader);
  const layer = createShape(gl, program, shapes.layer, 2);
  const uniform = (name: string) => gl.getUniformLocation(program, name);
  const [matrixAt, eyeAt] = [uniform('matrix'), uniform('eye')];
  const [topAt, layersAt, driftAt] = [uniform('top'), uniform('layers'), uniform('drift')];
  gl.useProgram(program);
  gl.uniform1i(uniform('ground'), 0);
  gl.uniform1i(uniform('puffs'), 1);

  const ground = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, ground);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, shapes.columns, shapes.rows, 0, gl.RG, gl.FLOAT, shapes.units);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const puffs = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, puffs);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, side, side, 0, gl.RGBA, gl.UNSIGNED_BYTE, shapes.puffs);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);

  // A failed upload reports nothing by itself.
  const error = gl.getError();
  if (error) throw new Error(`WebGL error ${error} while the clouds were put on the graphics card.`);

  return ({ top, layers, drift }: Clouds, { matrix, eye }: Sight) => {
    gl.useProgram(wallProgram);
    gl.uniformMatrix4fv(wallMatrixAt, false, matrix);
    gl.uniform1f(wallTopAt, top * metre);
    gl.bindVertexArray(walls);
    gl.drawArrays(gl.TRIANGLES, 0, shapes.walls.length / 4);

    gl.useProgram(program);
    [ground, puffs].forEach((texture, unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
    });
    gl.uniformMatrix4fv(matrixAt, false, matrix);
    gl.uniform3f(eyeAt, ...eye);
    gl.uniform1f(topAt, top * metre);
    gl.uniform1f(layersAt, layers);
    // The numbers of the graphics card are too coarse for a drift that grows for an hour.
    gl.uniform1f(driftAt, drift % 1);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.bindVertexArray(layer);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, shapes.layer.length / 2, layers);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
  };
}
