// Draws the ground at one moment of the flight.
import type { Ground } from './ground';
import { eye, northTurn, picture, type Moment } from './path';

/** Metres from west to east and from north to south on the light picture, which shows the whole model of the valley. */
const [mapWidth, mapHeight] = [3000 * picture.cell, 1940 * picture.cell];

const page = [0xf5 / 255, 0xf5 / 255, 0xf7 / 255] as const;

/** A number as GLSL wants it. */
const float = (value: number) => (Number.isInteger(value) ? `${value}.` : String(value));

const groundVertex = (isClose: boolean) => `#version 300 es
precision highp float;
layout(location = 0) in vec4 corner;
uniform vec4 turn;     // cosine and sine of the heading, cosine and sine of the pitch
uniform vec4 lens;     // focal length, distance, pitch, how round
uniform vec4 place;    // of the eye on the screen, and the size of the screen
uniform vec4 land;     // rise, curve, nearest, farthest
out vec3 at;           // from the eye, with the earth's curve
out vec2 onStart;      // the place on the start picture
out float wall, away;
${isClose ? 'out vec3 seen; // from the camera: right, ahead, up' : ''}
void main() {
  float drop = dot(corner.xz, corner.xz) * ${float(0.87 / 12742000)};
  at = vec3(corner.x, corner.y - drop, corner.z);
  wall = corner.w;
  vec3 whole = corner.xyz + vec3(${float(eye.east)}, ${float(eye.metres)}, ${float(eye.south)});
  onStart = vec2(whole.x / ${float(picture.cell)} - ${float(picture.left)},
    ${float(picture.top - picture.above)} + whole.z / ${float(picture.cell)} * ${float(picture.row)} - (whole.y - ${float(picture.lowest)}) * ${float(picture.metre)})
    / vec2(${float(picture.width)}, ${float(picture.height)});

  float up = (corner.y - drop * land.y) * land.x;
  float right = corner.x * turn.x + corner.z * turn.y, ahead = corner.x * turn.y - corner.z * turn.x;
  float beyond = ahead * turn.z - up * turn.w, w = lens.y + beyond;
  vec2 flatly = vec2(right, ahead * turn.w + up * turn.z);
${
  isClose
    ? `
  seen = vec3(right, ahead + lens.y * turn.z, up - lens.y * turn.w);
  float dist = length(seen);
  w = max(w, .15 * dist);
  vec2 roundly = vec2(atan(seen.x, seen.y), atan(seen.z, length(seen.xy)) + lens.z);
  vec2 screen = mix(flatly / w, roundly, lens.w);
  w = mix(w, dist, lens.w);
  flatly = screen * w;`
    : ''
}
  away = w;
  vec2 middle = vec2(place.x / place.z * 2. - 1., 1. - place.y / place.w * 2.);
  gl_Position = vec4(middle * w + flatly * lens.x * 2. / place.zw,
    lens.y > 3e5 ? beyond / 1.5e5 * w : ((land.w + land.z) * w - 2. * land.w * land.z) / (land.w - land.z), w);
}`;

const groundFragment = (isClose: boolean) => `#version 300 es
precision highp float;
in vec3 at;
in vec2 onStart;
in float wall, away;
${isClose ? 'in vec3 seen;' : ''}
uniform sampler2D light, sky, start;
uniform vec4 tone;     // shares of the haze, the skyline picture and the start picture; the bearing in the middle
uniform vec4 fade;     // as in Moment, and the share of the page behind
uniform vec2 skyline;  // its upper edge in degrees, and whether it covers what lies around the eye
out vec4 colour;
const vec3 paper = vec3(.990, 1.002, 1.012), page = vec3(${page.join()});
void main() {
${isClose ? '  if (seen.y < -.1 * abs(seen.x)) discard;' : ''}
  vec3 c;
  if (wall > -.5) {
    float side = tanh(.9 * dFdx(at.z) / (abs(dFdx(at.x)) + .001));
    c = min(paper * (.93 - .13 * pow(clamp(wall, 0., 1.), .8) + .05 * side), 1.);
    c = mix(c, page, tone.x);
  } else {
    vec2 onLight = (at.xz + vec2(${float(eye.east)}, ${float(eye.south)})) / vec2(${float(mapWidth)}, ${float(mapHeight)});
    c = min(paper * texture(light, onLight).r, 1.);
    c = mix(c, page, pow(clamp((away - 4000.) / 38000., 0., 1.), .6) * .72 * tone.x);
  }
  vec4 before = texture(start, onStart);
  c = mix(c, before.rgb + page * (1. - before.a), tone.z);
  colour = vec4(c, 1.);
${
  isClose
    ? `
  float way = length(at.xz);
  float bearing = mod(degrees(atan(at.x, -at.z)) + ${float(northTurn)}, 360.);
  vec2 onSky = vec2((bearing - 35.) / 290., (skyline.x - degrees(atan(at.y, way))) / (skyline.x + 7.));
  // Without its derivatives, since the bearing jumps from 360 to 0.
  vec4 painted = textureLod(sky, onSky, 0.);
  // Until the eye is there, what lies around it and behind it keeps the light of the map.
  float aside = abs(mod(bearing - tone.w + 180., 360.) - 180.);
  float ready = mix(smoothstep(300., 2500., way) * smoothstep(140., 75., aside), 1., skyline.y);
  if (wall < -.5 && all(greaterThanEqual(onSky, vec2(0.))) && all(lessThanEqual(onSky, vec2(1.))))
    c = mix(c, painted.rgb / max(painted.a, .01), tone.y * ready * painted.a);
  // As on the page, the ground close by gives way to what lies behind it.
  float below = -degrees(atan(seen.z, length(seen.xy)));
  float gone = fade.x * clamp((below - fade.y) / (fade.z - fade.y), 0., 1.);
  colour = vec4(c, 1.) * (1. - gone) + vec4(page, 1.) * fade.w * gone;`
    : ''
}
}`;

// The start picture behind the ground, and then only its soft shadow, the part of it that one can see through.
const behindVertex = `#version 300 es
uniform vec4 box;
out vec2 onStart;
void main() {
  onStart = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  gl_Position = vec4(mix(box.xy, box.zw, onStart), 0., 1.);
}`;
const behindFragment = `#version 300 es
precision highp float;
in vec2 onStart;
uniform sampler2D start;
uniform vec2 shares;   // of the shadow and of the whole picture
out vec4 colour;
void main() {
  vec4 c = texture(start, onStart);
  colour = vec4(c.rgb * shares.y, mix(min(c.a, .42), c.a, shares.y)) * shares.x;
}`;

interface Pictures {
  /** The light of the start picture, seen from straight above. */
  light: ImageBitmap;
  /** The skyline picture, from 35 to 325 degrees and from `top` down to -7. */
  sky: ImageBitmap;
  start: ImageBitmap;
}

type Draw = (moment: Moment, width: number, height: number) => void;

/**
 * Puts all that the flight needs on the graphics card, and returns the function that draws it. `top` is the angle of
 * the upper edge of the skyline picture.
 */
export function createScene(gl: WebGL2RenderingContext, ground: Ground, pictures: Pictures, top: number): Draw {
  const link = (vertex: string, fragment: string) => {
    const program = gl.createProgram();
    for (const [kind, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(kind)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    return program;
  };
  // All are sent off before the first is asked for, so that the browser can work on them at the same time.
  const [far, near, behind] = [
    link(groundVertex(false), groundFragment(false)),
    link(groundVertex(true), groundFragment(true)),
    link(behindVertex, behindFragment),
  ].map((program) => ({ program, places: new Map<string, WebGLUniformLocation | null>() }));
  let current = far!;
  const use = (next: typeof current) => {
    current = next;
    gl.useProgram(next.program);
    if (next.places.size) return;
    if (!gl.getProgramParameter(next.program, gl.LINK_STATUS)) {
      const shaders = gl.getAttachedShaders(next.program) ?? [];
      throw new Error(`${gl.getProgramInfoLog(next.program)} ${shaders.map((shader) => gl.getShaderInfoLog(shader))}`);
    }
    ['light', 'sky', 'start'].forEach((name, unit) => gl.uniform1i(placeOf(name), unit));
  };
  const placeOf = (name: string) => {
    if (!current.places.has(name)) current.places.set(name, gl.getUniformLocation(current.program, name));
    return current.places.get(name)!;
  };

  const [nothing, corners] = [gl.createVertexArray(), gl.createVertexArray()];
  gl.bindVertexArray(corners);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, ground.corners, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ground.triangles, gl.STATIC_DRAW);

  [pictures.light, pictures.sky, pictures.start].forEach((from, unit) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    if (unit === 0) gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, from);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, from);
    from.close();
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (unit > 0) return gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D);
    const sharper = gl.getExtension('EXT_texture_filter_anisotropic');
    if (sharper) gl.texParameterf(gl.TEXTURE_2D, sharper.TEXTURE_MAX_ANISOTROPY_EXT, 8);
  });
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  const error = gl.getError();
  if (error) throw new Error(`WebGL error ${error} while the ground was put on the graphics card.`);

  return (moment, width, height) => {
    const { focal, distance, pitch, heading, round, x, y, box } = moment;
    const behindShare = 1 - moment.haze;
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.clearColor(page[0] * behindShare, page[1] * behindShare, page[2] * behindShare, behindShare);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    if (moment.shadow > 0) {
      use(behind!);
      gl.bindVertexArray(nothing);
      gl.uniform2f(placeOf('shares'), moment.shadow, moment.behind);
      const across = (at: number) => (at / width) * 2 - 1;
      const down = (at: number) => 1 - (at / height) * 2;
      gl.uniform4f(placeOf('box'), across(box.x), down(box.y), across(box.x + box.width), down(box.y + box.height));
      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.disable(gl.BLEND);
    }

    gl.enable(gl.DEPTH_TEST);
    use(moment.fade[0] > 0 ? near! : far!);
    const [cosH, sinH, cosP, sinP] = [Math.cos(heading), Math.sin(heading), Math.cos(pitch), Math.sin(pitch)];
    gl.bindVertexArray(corners);
    gl.uniform4f(placeOf('turn'), cosH, sinH, cosP, sinP);
    gl.uniform4f(placeOf('lens'), focal, distance, pitch, round);
    gl.uniform4f(placeOf('place'), x, y, width, height);
    gl.uniform4f(placeOf('land'), moment.rise, moment.curve, Math.max(2, distance * sinP * 0.3), distance + 9e4);
    gl.uniform4f(placeOf('tone'), moment.haze, moment.painted, moment.start, moment.centre);
    gl.uniform4f(placeOf('fade'), ...moment.fade, behindShare);
    gl.uniform2f(placeOf('skyline'), top, moment.everywhere);

    const half = Math.max(x, width - x) / focal + 0.06;
    for (const part of ground.parts) {
      if (distance < 6e4) {
        const ahead = part.east * sinH - part.south * cosH + distance * cosP;
        const right = part.east * cosH + part.south * sinH;
        const way = Math.hypot(ahead, right);
        const reach = round > 0.99 ? half : Math.min(1.7, half * (1 + sinP));
        if (way > part.radius && Math.abs(Math.atan2(right, ahead)) - Math.asin(part.radius / way) > reach) continue;
      }
      gl.drawElements(gl.TRIANGLES, part.count, gl.UNSIGNED_INT, 4 * part.first);
    }
    if (moment.haze < 1) gl.drawElements(gl.TRIANGLES, ground.walls.count, gl.UNSIGNED_INT, 4 * ground.walls.first);
  };
}
