import type { Sight, Spot } from './points';
import type { Place, Surface } from './surface';
import { buildProgram } from './terrain';
import { metre } from './view';

/** How far the cut reaches to each side of the name and towards the visitor, in map units: 3 and 15 km. */
const reach = 34;
const depth = 175;
/** Map units from the lowest place of the profile down to the floor. */
const base = 7;

/** The ground opened at a name, down to a floor: a wall through the name, two sides and an end. */
export interface Cut extends Place {
  /** The side to which it opens and from which the wall is seen, in radians, as the camera's azimuth. */
  direction: number;
  reach: number;
  depth: number;
  /** The height of the floor; ground that lies lower stays. */
  floor: number;
  /** The walls, three corners for each triangle: x, y, z in map units with y up, and how far that is below the ground. */
  corners: Float32Array;
  /** How many corners belong to the profile; they come first. */
  profileCorners: number;
  /** Along the upper and the lower edge of the profile, as far as the region goes. */
  edges: Spot[];
  /** Whether the ground is opened at this place. */
  covers(x: number, y: number): boolean;
}

/** The place so far to the right of the name, seen from the side to which the cut opens, and so far before the wall. */
const placeAt = ({ x, y }: Place, direction: number, right: number, before: number) => {
  const [sin, cos] = [Math.sin(direction), Math.cos(direction)];
  return [x + cos * right + sin * before, y - sin * right + cos * before] as const;
};

// Where a wall takes the height of the ground, about every half cell; the middle of `across` is the name.
const across = Array.from({ length: 101 }, (_, at) => (at / 50 - 1) * reach);
const along = Array.from({ length: 259 }, (_, at) => (at / 258) * depth);

/**
 * The direction whose profile has the largest difference in height, on the side that is closer to the azimuth. The
 * difference counts less the more of the wall lies outside the region, or a sliver of wall could decide.
 */
export function bestDirection(surface: Surface, place: Place, azimuth: number): number {
  const directions = Array.from({ length: 180 }, (_, degrees) => (degrees * Math.PI) / 180);
  const weighed = directions.map((direction) => {
    // Outside the region there is no height, and its border is no slope.
    const heights = across.map((right) => surface.height(...placeAt(place, direction, right, 0))).filter(Boolean);
    return (Math.max(...heights) - Math.min(...heights)) * heights.length;
  });
  const best = directions[weighed.indexOf(Math.max(...weighed))]!;
  // The opposite direction shows the same profile mirrored.
  return Math.cos(best - azimuth) < 0 ? best - Math.PI : best;
}

export function buildCut(surface: Surface, { x, y }: Place, direction: number): Cut {
  const groundAt = (right: number, before: number) => {
    const [east, south] = placeAt({ x, y }, direction, right, before);
    return { east, south, height: surface.height(east, south) };
  };
  const profile = across.map((right) => groundAt(right, 0));
  const floor = Math.max(0, Math.min(...profile.flatMap(({ height }) => height || [])) - base);

  const corners: number[] = [];
  const addWall = (places: ReturnType<typeof groundAt>[]) => {
    places.slice(1).forEach((b, at) => {
      const a = places[at]!;
      // At the border of the region the wall ends upright; beyond it, it has no height.
      const [topA, topB] = [a.height || b.height, b.height || a.height].map((height) => Math.max(floor, height)) as [number, number];
      const footA = [a.east, floor, a.south, topA - floor];
      corners.push(a.east, topA, a.south, 0, ...footA, b.east, topB, b.south, 0);
      corners.push(b.east, topB, b.south, 0, ...footA, b.east, floor, b.south, topB - floor);
    });
  };
  addWall(profile);
  const profileCorners = corners.length / 4;
  addWall(along.map((before) => groundAt(-reach, before)));
  addWall(along.map((before) => groundAt(reach, before)));
  addWall(across.map((right) => groundAt(right, depth)));

  const [sin, cos] = [Math.sin(direction), Math.cos(direction)];
  return {
    x,
    y,
    direction,
    reach,
    depth,
    floor,
    corners: new Float32Array(corners),
    profileCorners,
    edges: profile
      .filter(({ height }) => height)
      .flatMap(({ east, south, height }) => [floor, Math.max(floor, height)].map((height) => ({ x: east, y: south, height }))),
    covers(east, south) {
      const [right, before] = [(east - x) * cos - (south - y) * sin, (east - x) * sin + (south - y) * cos];
      return Math.abs(right) < reach && before > 0 && before < depth;
    },
  };
}

const vertexShader = `#version 300 es
in vec4 corner;
uniform mat4 matrix;
out float height, under;
void main() {
  height = corner.y;
  under = corner.w;
  gl_Position = matrix * vec4(corner.xyz, 1.);
  // Drawn a little closer, or the edge of the ground behind would leave specks on the walls.
  gl_Position.z -= .0007 * gl_Position.w;
}`;

const fragmentShader = `#version 300 es
precision highp float;
in float height, under;
uniform bool profile;
uniform float edge;
out vec4 colour;
void main() {
  // A thin line every 200 m.
  float lines = height / ${200 * metre};
  float line = 1. - smoothstep(0., 1.6 * fwidth(lines), min(fract(lines), 1. - fract(lines)));
  colour = vec4(vec3((profile ? .97 : .84) * (1. - .14 * line)), 1.);
  // The way to the outline in pixels, straight and not downwards, so that the red is as wide on a steep slope.
  float way = under / max(length(vec2(dFdx(under), dFdy(under))), 1e-6);
  if (profile) colour.rgb = mix(vec3(.784, .063, .18), colour.rgb, clamp(way - edge + .5, 0., 1.));
}`;

/** Returns the function that draws the walls of a cut; they go to the graphics card once, not for each frame. */
export function createCutWalls(gl: WebGL2RenderingContext) {
  const program = buildProgram(gl, vertexShader, fragmentShader);
  const uniform = (name: string) => gl.getUniformLocation(program, name);
  const [matrixAt, profileAt, edgeAt] = [uniform('matrix'), uniform('profile'), uniform('edge')];

  const shape = gl.createVertexArray();
  gl.bindVertexArray(shape);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  const corner = gl.getAttribLocation(program, 'corner');
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 4, gl.FLOAT, false, 0, 0);
  let sent: Cut | undefined;

  return (cut: Cut, { matrix, width }: Sight) => {
    if (cut !== sent) {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, cut.corners, gl.DYNAMIC_DRAW);
      sent = cut;
    }
    gl.useProgram(program);
    gl.uniformMatrix4fv(matrixAt, false, matrix);
    gl.uniform1f(edgeAt, (2 * gl.drawingBufferWidth) / width);
    gl.bindVertexArray(shape);
    gl.uniform1i(profileAt, 1);
    gl.drawArrays(gl.TRIANGLES, 0, cut.profileCorners);
    gl.uniform1i(profileAt, 0);
    gl.drawArrays(gl.TRIANGLES, cut.profileCorners, cut.corners.length / 4 - cut.profileCorners);
  };
}
