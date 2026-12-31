import type { Cut } from './cut';
import type { Ground } from './ground';

/** The greys that lie over the ground; both show the map with a margin of 40 units on every side. */
export interface Pictures {
  relief: ImageBitmap;
  river?: ImageBitmap;
}

const vertexShader = `#version 300 es
in vec3 corner;
uniform mat4 matrix;
uniform bool pressed;
uniform float cutFloor;
out vec3 place;
void main() {
  place = corner;
  gl_Position = matrix * vec4(corner.x, pressed ? cutFloor : corner.y, corner.z, 1.);
}`;

const fragmentShader = `#version 300 es
precision highp float;
in vec3 place;
uniform sampler2D relief, river;
uniform bool walls, pressed, hasCut, isMuted;
uniform float riverEdge, cutFloor;
// Where the cut is, the sine and cosine of its direction, and how far it reaches to the sides and to the front.
uniform vec2 cutPlace, cutDirection, cutSize;
out vec4 colour;
void main() {
  vec2 way = place.xz - cutPlace;
  float right = dot(way, vec2(cutDirection.y, -cutDirection.x));
  float before = dot(way, cutDirection);
  bool isOpened = hasCut && abs(right) < cutSize.x && before > 0. && before < cutSize.y && place.y > cutFloor;
  if (isOpened != pressed) discard;
  if (pressed) {
    colour = vec4(vec3(.99), 1.);
    return;
  }
  if (walls) {
    float grey = mix(.70, .93, clamp((place.y + 4.) / 60., 0., 1.));
    colour = vec4(grey, grey, grey + .008, 1.);
    return;
  }
  vec2 at = (place.xz + 40.) / vec2(1080., 726.505);
  float water = smoothstep(riverEdge - .06, riverEdge + .06, texture(river, at).r);
  float grey = mix(texture(relief, at).r, 1., isMuted ? .06 : 0.);
  colour = vec4(mix(vec3(grey), isMuted ? vec3(.62, .64, .68) : vec3(.784, .063, .18), water), 1.);
}`;

export function buildProgram(gl: WebGL2RenderingContext, vertex: string, fragment: string) {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program) || 'The program of the map cannot be built.');
  }
  return program;
}

/** Puts corners of `size` numbers each on the graphics card, as the `corner` of the program. */
export function createShape(gl: WebGL2RenderingContext, program: WebGLProgram, corners: Float32Array, size: number) {
  const shape = gl.createVertexArray();
  gl.bindVertexArray(shape);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, corners, gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(program, 'corner');
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, size, gl.FLOAT, false, 0, 0);
  return shape;
}

/** Puts all that the terrain needs on the graphics card, and returns the function that draws it. */
export function createTerrain(gl: WebGL2RenderingContext, ground: Ground, pictures: Pictures) {
  const program = buildProgram(gl, vertexShader, fragmentShader);
  const uniform = (name: string) => gl.getUniformLocation(program, name);
  const [matrixAt, wallsAt, riverEdgeAt] = [uniform('matrix'), uniform('walls'), uniform('riverEdge')];
  const pressedAt = uniform('pressed');
  const [cutPlaceAt, cutDirectionAt, cutSizeAt] = [uniform('cutPlace'), uniform('cutDirection'), uniform('cutSize')];
  const [cutFloorAt, hasCutAt, isMutedAt] = [uniform('cutFloor'), uniform('hasCut'), uniform('isMuted')];
  gl.useProgram(program);
  gl.uniform1i(uniform('relief'), 0);
  gl.uniform1i(uniform('river'), 1);

  const walls = createShape(gl, program, ground.walls, 3);
  const surface = createShape(gl, program, ground.corners, 3);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ground.triangles, gl.STATIC_DRAW);

  const sharpen = gl.getExtension('EXT_texture_filter_anisotropic');
  const textures = [pictures.relief, pictures.river].filter((picture) => !!picture).map((picture) => {
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, picture);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    if (sharpen) gl.texParameterf(gl.TEXTURE_2D, sharpen.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    return texture;
  });

  // The calls above report nothing by themselves, for example when the memory of the graphics card is full.
  const error = gl.getError();
  if (error) throw new Error(`WebGL error ${error} while the map was put on the graphics card.`);

  return (matrix: Float32Array, distance: number, isMuted: boolean, cut?: Cut, hasWalls = true) => {
    gl.useProgram(program);
    textures.forEach((texture, unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
    });
    gl.uniformMatrix4fv(matrixAt, false, matrix);
    // The closer the camera, the narrower the river, so that it does not hide the ground beside it.
    const closeness = Math.max(0, Math.min(1, (1100 - distance) / 750));
    // Without a river, the shader may read a picture of another layer in its place, but no value there reaches 2.
    gl.uniform1f(riverEdgeAt, pictures.river ? 0.62 + 0.28 * closeness : 2);

    gl.uniform1i(isMutedAt, isMuted ? 1 : 0);
    gl.uniform1i(hasCutAt, cut ? 1 : 0);
    if (cut) {
      gl.uniform2f(cutPlaceAt, cut.x, cut.y);
      gl.uniform2f(cutDirectionAt, Math.sin(cut.direction), Math.cos(cut.direction));
      gl.uniform2f(cutSizeAt, cut.reach, cut.depth);
      gl.uniform1f(cutFloorAt, cut.floor);
    }

    gl.uniform1i(wallsAt, 0);
    gl.bindVertexArray(surface);
    gl.drawElements(gl.TRIANGLES, ground.triangles.length, gl.UNSIGNED_INT, 0);
    if (cut) {
      // The floor is the opened ground once more, pressed flat, so it ends where the ground does.
      gl.uniform1i(pressedAt, 1);
      gl.drawElements(gl.TRIANGLES, ground.triangles.length, gl.UNSIGNED_INT, 0);
      gl.uniform1i(pressedAt, 0);
    }
    if (hasWalls) {
      gl.uniform1i(wallsAt, 1);
      gl.bindVertexArray(walls);
      gl.drawArrays(gl.TRIANGLES, 0, ground.walls.length / 3);
    }
    gl.bindVertexArray(null);
  };
}
