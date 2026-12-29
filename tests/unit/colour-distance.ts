type Three = [number, number, number];

const linearOf = (hex: string) =>
  [1, 3, 5].map((at) => {
    const value = parseInt(hex.slice(at, at + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  }) as Three;

const times = (matrix: Three[], [a, b, c]: Three) => matrix.map(([x, y, z]) => x * a + y * b + z * c) as Three;

const unchanged: Three[] = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];
// Machado, Oliveira and Fernandes, "A Physiologically-based Model for Simulation of Color Vision Deficiency", 2009.
const withoutRed: Three[] = [
  [0.152286, 1.052583, -0.204868],
  [0.114503, 0.786281, 0.099216],
  [-0.003882, -0.048116, 1.051998],
];
const withoutGreen: Three[] = [
  [0.367322, 0.860646, -0.227968],
  [0.280085, 0.672501, 0.047413],
  [-0.01182, 0.04294, 0.968881],
];

/** What an eye makes of the red, green and blue of a screen, as linear light. */
export const eyes = { 'all cones': unchanged, 'no red cones': withoutRed, 'no green cones': withoutGreen };

/** From linear sRGB to CIELAB, for the white of the screen. */
function labOf(light: Three): Three {
  const toXyz: Three[] = [
    [0.4124564, 0.3575761, 0.1804375],
    [0.2126729, 0.7151522, 0.072175],
    [0.0193339, 0.119192, 0.9503041],
  ];
  const white = times(toXyz, [1, 1, 1]);
  const [x, y, z] = times(toXyz, light).map((value, i) => {
    const share = value / white[i]!;
    return share > 216 / 24389 ? Math.cbrt(share) : (share * 24389) / 27 / 116 + 16 / 116;
  }) as Three;
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

/** CIEDE2000 between two colours in CIELAB. */
export function labDistance([l1, a1, b1]: Three, [l2, a2, b2]: Three): number {
  const degrees = Math.PI / 180;
  const flat = (chroma: number) => Math.sqrt(chroma ** 7 / (chroma ** 7 + 25 ** 7));
  const stretch = 1 + 0.5 * (1 - flat((Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2));
  const [c1, c2] = [Math.hypot(a1 * stretch, b1), Math.hypot(a2 * stretch, b2)];
  const hue = (a: number, b: number) => (Math.atan2(b, a * stretch) / degrees + 360) % 360;
  const [h1, h2] = [hue(a1, b1), hue(a2, b2)];

  const grey = c1 * c2 === 0;
  const turn = grey ? 0 : ((h2 - h1 + 540) % 360) - 180;
  const [lightness, chroma] = [(l1 + l2) / 2, (c1 + c2) / 2];
  const middle = grey ? h1 + h2 : h1 + turn / 2;

  const cosine = (factor: number, shift: number) => Math.cos((factor * middle + shift) * degrees);
  const t = 1 - 0.17 * cosine(1, -30) + 0.24 * cosine(2, 0) + 0.32 * cosine(3, 6) - 0.2 * cosine(4, -63);
  const fromBlue = (((middle + 360) % 360) - 275) / 25;
  const twist = -Math.sin(60 * Math.exp(-(fromBlue ** 2)) * degrees) * 2 * flat(chroma);

  const inLightness = (l2 - l1) / (1 + (0.015 * (lightness - 50) ** 2) / Math.sqrt(20 + (lightness - 50) ** 2));
  const inChroma = (c2 - c1) / (1 + 0.045 * chroma);
  const inHue = (2 * Math.sqrt(c1 * c2) * Math.sin((turn / 2) * degrees)) / (1 + 0.015 * chroma * t);
  return Math.sqrt(inLightness ** 2 + inChroma ** 2 + inHue ** 2 + twist * inChroma * inHue);
}

/** CIEDE2000 between two colours such as `#c8102e`, as an eye sees them. */
export function distance(one: string, other: string, eye: Three[] = unchanged): number {
  const seen = (hex: string) =>
    labOf(times(eye, linearOf(hex)).map((value) => Math.min(1, Math.max(0, value))) as Three);
  return labDistance(seen(one), seen(other));
}

/** The contrast between two colours that WCAG asks for, from 1 to 21. */
export function contrast(one: string, other: string): number {
  const [dark, bright] = [one, other]
    .map((hex) => 0.05 + times([[0.2126, 0.7152, 0.0722]], linearOf(hex))[0])
    .sort((a, b) => a - b) as [number, number];
  return bright / dark;
}
