import type { Sight } from './points';
import { groundOf, type Place, type Surface } from './surface';
import { buildProgram } from './terrain';

/** Six numbers for each arc: x, height and y of both ends. */
export function placeArcs(pairs: readonly (readonly [Place, Place])[], surface: Surface) {
  const endOf = (place: Place) => [place.x, groundOf(surface, place).height, place.y];
  // Two names can stand at one place, and nothing leads from there to there.
  const apart = pairs.filter(([from, to]) => from.x !== to.x || from.y !== to.y);
  return new Float32Array(apart.flatMap(([from, to]) => [...endOf(from), ...endOf(to)]));
}

/** Straight pieces of one arc. */
const pieces = 32;

const vertexShader = `#version 300 es
in vec3 start, end;
uniform mat4 matrix;
uniform vec2 canvas;
uniform float halfWidth;
out float across;
void main() {
  float way = float(gl_VertexID >> 1) / ${pieces}.;
  float rise = min(90., 8. + .26 * length(end.xz - start.xz));
  vec3 place = mix(start, end, way);
  place.y += rise * 4. * way * (1. - way);
  vec3 ahead = end - start;
  ahead.y += rise * 4. * (1. - 2. * way);

  gl_Position = matrix * vec4(place, 1.);
  vec4 change = matrix * vec4(ahead, 0.);
  // Where the arc goes on the screen; the usual difference of two places would turn round behind the camera.
  vec2 along = (change.xy * gl_Position.w - gl_Position.xy * change.w) * canvas;
  along /= max(length(along), 1e-6);
  // One pixel more for the smooth edge.
  across = (float(gl_VertexID & 1) * 2. - 1.) * (halfWidth + 1.);
  gl_Position.xy += vec2(-along.y, along.x) * across * 2. / canvas * gl_Position.w;
}`;

const fragmentShader = `#version 300 es
precision highp float;
in float across;
uniform float halfWidth;
uniform vec4 ink;
out vec4 colour;
void main() {
  colour = ink * clamp(halfWidth - abs(across) + .5, 0., 1.);
}`;

/** One over the other, with the width in CSS pixels. The white parts an arc from the red river. */
const strokes: { width: number; ink: [red: number, green: number, blue: number, share: number] }[] = [
  { width: 3.6, ink: [0.7, 0.7, 0.7, 0.7] },
  { width: 1.6, ink: [0.784, 0.063, 0.18, 1] },
];

/**
 * Puts all that the arcs need on the graphics card, and returns the function that draws them, also where a mountain is
 * in the way.
 */
export function createArcs(gl: WebGL2RenderingContext) {
  const program = buildProgram(gl, vertexShader, fragmentShader);
  const uniform = (name: string) => gl.getUniformLocation(program, name);
  const [matrixAt, canvasAt, halfWidthAt, inkAt] = [uniform('matrix'), uniform('canvas'), uniform('halfWidth'), uniform('ink')];

  const shape = gl.createVertexArray();
  const buffer = gl.createBuffer();
  gl.bindVertexArray(shape);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  ['start', 'end'].forEach((name, at) => {
    const place = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(place);
    gl.vertexAttribPointer(place, 3, gl.FLOAT, false, 24, at * 12);
    gl.vertexAttribDivisor(place, 1);
  });

  return (arcs: Float32Array, { matrix, width: canvasWidth }: Sight) => {
    if (!arcs.length) return;
    // Each time, because there are only a few.
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, arcs, gl.STREAM_DRAW);
    const density = gl.drawingBufferWidth / canvasWidth;
    gl.useProgram(program);
    gl.uniformMatrix4fv(matrixAt, false, matrix);
    gl.uniform2f(canvasAt, gl.drawingBufferWidth, gl.drawingBufferHeight);

    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(shape);
    for (const { width, ink } of strokes) {
      gl.uniform1f(halfWidthAt, (width / 2) * density);
      gl.uniform4f(inkAt, ...ink);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 2 * (pieces + 1), arcs.length / 6);
    }
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
  };
}
