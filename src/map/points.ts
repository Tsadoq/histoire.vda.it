import { groundOf, type Place, type Surface } from './surface';
import { buildProgram } from './terrain';
import { matrixOf, type Lens, type View } from './view';

/** The colour of the points while colours tell nothing. */
export const grey = '#55555c';

/** A name on the map. */
export interface ShownName extends Place {
  id: string;
  name: string;
  /** Whether the place is known only roughly. */
  approximate: boolean;
  /** As `#rrggbb`. */
  colour: string;
  /** The known height in map units, in place of that of the ground. */
  ownHeight?: number;
  /**
   * Only while the related names are open. The open name and those related to it are larger and show also where a
   * mountain stands before them; the others, with `false`, fade and are not written.
   */
  isRelated?: boolean;
}

/** A place with the height of the ground there, in map units. */
export interface Spot extends Place {
  height: number;
}

interface PlacedName extends ShownName, Spot {
  /** The ground on which it stands; outside the region that is the closest edge. */
  ground: readonly [x: number, y: number];
  isChosen: boolean;
  /** Shows before all ground, and larger. */
  isInFront: boolean;
  isFaded: boolean;
}

/** The names on the map; a change makes a new list. The first ones come first when there is no room for all. */
export type Places = readonly PlacedName[];

export function placeNames(names: readonly ShownName[], chosen: string | undefined, surface: Surface): Places {
  return names
    .map((name) => {
      const { at: ground, height } = groundOf(surface, name);
      const isChosen = name.id === chosen;
      const isInFront = isChosen || !!name.isRelated;
      const isFaded = name.isRelated === false && !isChosen;
      return { ...name, ground, height: name.ownHeight ?? height, isChosen, isInFront, isFaded };
    })
    .sort((a, b) => +b.isChosen - +a.isChosen || +b.isInFront - +a.isInFront);
}

/** How one frame shows the map and its points; lengths on the screen are in CSS pixels. */
export interface Sight {
  matrix: Float32Array;
  /** The camera, with y up. */
  eye: readonly [x: number, y: number, z: number];
  width: number;
  height: number;
  /** With the white edge; that of a grey point can be thinner. */
  radius: number;
  chosenRadius: number;
  /** Map units from a point towards the camera in which no ground hides it, or a slope would cut its lower half. */
  free: number;
}

export function sightOf(view: View, lens: Lens, width: number, height: number, names: number): Sight {
  const { x, y, distance, azimuth, pitch } = view;
  const unit = lens.focal / distance;
  // Fewer names get larger points, so that their colours can be told apart from afar.
  const radius = Math.min(5 + 0.12 * unit, Math.max(2.8, 1.5 + (110 * unit) / Math.sqrt(names)));
  return {
    matrix: matrixOf(view, lens, width, height),
    eye: [
      x + distance * Math.sin(azimuth) * Math.cos(pitch),
      view.height + distance * Math.sin(pitch),
      y + distance * Math.cos(azimuth) * Math.cos(pitch),
    ],
    width,
    height,
    radius,
    chosenRadius: Math.max(8, 1.5 * radius),
    free: Math.min(12, 1 + (3 * radius) / unit),
  };
}

/** Where a place is on the canvas, in CSS pixels; nothing when its point lies outside the picture. */
export function project(
  { x, y, height: up }: Spot,
  { matrix: m, width, height, radius }: Pick<Sight, 'matrix' | 'width' | 'height' | 'radius'>,
): [x: number, y: number] | undefined {
  const depth = m[3]! * x + m[7]! * up + m[11]! * y + m[15]!;
  if (depth <= 0) return undefined;
  const across = (m[0]! * x + m[4]! * up + m[8]! * y + m[12]!) / depth;
  const upward = (m[1]! * x + m[5]! * up + m[9]! * y + m[13]!) / depth;
  const [right, down] = [((across + 1) / 2) * width, ((1 - upward) / 2) * height];
  const isInside = right > -radius && right < width + radius && down > -radius && down < height + radius;
  return isInside ? [right, down] : undefined;
}

/** Whether no mountain hides a name from the camera. */
export function isSeen({ x, y, height, isInFront }: PlacedName, { eye, free }: Sight, surface: Surface): boolean {
  if (isInFront) return true;
  const [east, up, south] = [eye[0] - x, eye[1] - height, eye[2] - y];
  const whole = Math.hypot(east, up, south);
  // Longer and longer steps, because a mountain farther away hides more.
  for (let way = free; way < whole; way += 1 + 0.03 * (way - free)) {
    const share = way / whole;
    const line = height + up * share;
    if (line > surface.highest) return true;
    if (surface.height(x + east * share, y + south * share) > line) return false;
  }
  return true;
}

/**
 * The closest name that can be seen within so many pixels. A faded one counts as farther away, or a press beside a
 * larger point would often open it.
 */
export function nameAt([x, y]: readonly [number, number], reach: number, places: Places, sight: Sight, surface: Surface) {
  return places
    .map((place) => {
      const at = project(place, sight);
      const way = at ? Math.hypot(at[0] - x, at[1] - y) : Infinity;
      return { place, way, rank: way + (place.isFaded ? sight.chosenRadius : 0) };
    })
    .filter(({ way }) => way <= reach)
    .sort((a, b) => a.rank - b.rank)
    .find(({ place }) => isSeen(place, sight, surface))?.place;
}

const vertexShader = `#version 300 es
// The look is 1 or 0 for an approximate position, for the chosen point, for one with a thin edge and for one before
// all ground.
in vec3 place;
in vec4 colour, look;
uniform mat4 matrix;
uniform vec3 eye;
uniform vec2 canvas;
// Of an ordinary point and of the chosen one.
uniform vec2 radii;
uniform float free, widestEdge;
out vec2 at;
flat out vec4 fill;
flat out float inner, radius, approximate;
void main() {
  fill = colour;
  approximate = look.x;
  radius = look.w > .5 ? radii.y * mix(.75, 1., look.y) : radii.x;
  inner = radius - widestEdge;
  // From afar the full edges of so many points would cover the ground and the river.
  if (look.z > look.y) radius = inner + min(widestEdge, inner / 2.);
  // One pixel more for the smooth edge.
  at = (vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.) * (radius + 1.);
  // On its way to the camera a point stays at the same place of the screen.
  gl_Position = matrix * vec4(place + normalize(eye - place) * free, 1.);
  gl_Position.xy += at * 2. / canvas * gl_Position.w;
  if (look.w > .5) gl_Position.z = -gl_Position.w;
}`;

/** In CSS pixels; parts a red point from the red river. */
const widestEdge = 1.5;

const fragmentShader = `#version 300 es
precision highp float;
in vec2 at;
flat in vec4 fill;
flat in float inner, radius, approximate;
out vec4 colour;
void main() {
  float way = length(at);
  float filled = clamp(inner - way + .5, 0., 1.);
  if (approximate > .5) filled *= clamp(way - .55 * inner + .5, 0., 1.);
  colour = vec4(mix(vec3(1.), fill.rgb, filled), 1.) * clamp(radius - way + .5, 0., 1.) * fill.a;
}`;

const attributes = [['place', 3], ['colour', 4], ['look', 4]] as const;
const numbersEach = 11;

function numbersOf(places: Places) {
  // What is drawn later covers what was drawn before.
  return new Float32Array(
    [...places].reverse().flatMap(({ x, y, height, colour, approximate, isChosen, isInFront, isFaded }) => {
      const [red, green, blue] = [1, 3, 5].map((at) => parseInt(colour.slice(at, at + 2), 16) / 255);
      const look = [approximate, isChosen, isFaded || colour === grey, isInFront].map(Number);
      return [x, height, y, red!, green!, blue!, isFaded ? 0.28 : 1, ...look];
    }),
  );
}

/**
 * Puts all that the points need on the graphics card, and returns the function that draws them. Squares, because
 * browsers leave out a `gl.POINTS` point as soon as its centre is outside the canvas.
 */
export function createPoints(gl: WebGL2RenderingContext) {
  const program = buildProgram(gl, vertexShader, fragmentShader);
  const uniform = (name: string) => gl.getUniformLocation(program, name);
  const [matrixAt, eyeAt, canvasAt, radiiAt] = [uniform('matrix'), uniform('eye'), uniform('canvas'), uniform('radii')];
  const [freeAt, edgeAt] = [uniform('free'), uniform('widestEdge')];

  const shape = gl.createVertexArray();
  const buffer = gl.createBuffer();
  gl.bindVertexArray(shape);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  let offset = 0;
  for (const [name, size] of attributes) {
    const at = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, size, gl.FLOAT, false, numbersEach * 4, offset);
    gl.vertexAttribDivisor(at, 1);
    offset += size * 4;
  }
  let uploaded: Places | undefined;

  return (places: Places, { matrix, eye, width, radius, chosenRadius, free }: Sight) => {
    if (places !== uploaded) {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, numbersOf(places), gl.DYNAMIC_DRAW);
      uploaded = places;
    }
    const density = gl.drawingBufferWidth / width;
    gl.useProgram(program);
    gl.uniformMatrix4fv(matrixAt, false, matrix);
    gl.uniform3f(eyeAt, ...eye);
    gl.uniform2f(canvasAt, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.uniform2f(radiiAt, radius * density, chosenRadius * density);
    gl.uniform1f(freeAt, free);
    gl.uniform1f(edgeAt, widestEdge * density);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.bindVertexArray(shape);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, places.length);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  };
}
